#include "nap.h"

#define NAP_PERSIST_KEY 3

#define UNCONFIRMED_AFTER_S (10 * 60)
#define GONE_AFTER_S (4 * 60 * 60)

static time_t s_last_request;

void nap_init(Nap *nap) {
  *nap = (Nap){ 0 };
  if (persist_get_size(NAP_PERSIST_KEY) == (int)sizeof(*nap)) {
    persist_read_data(NAP_PERSIST_KEY, nap, sizeof(*nap));
  }
  if (nap->state >= NAP_STATE_COUNT) {
    *nap = (Nap){ 0 };
  }
}

// Stored only when the nap itself changes, or now and then to keep `confirmed`
// recent: the phone answers every couple of minutes, and flash wears.
static void save_if_needed(const Nap *nap, const Nap *before) {
  static int32_t s_saved_at;
  if (nap->state != before->state || nap->start != before->start ||
      nap->elapsed != before->elapsed || nap->confirmed - s_saved_at >= UNCONFIRMED_AFTER_S ||
      nap->confirmed < s_saved_at) {
    persist_write_data(NAP_PERSIST_KEY, nap, sizeof(*nap));
    s_saved_at = nap->confirmed;
  }
}

bool nap_receive(DictionaryIterator *iter, Nap *nap, time_t now) {
  Tuple *state = dict_find(iter, MESSAGE_KEY_NAP_STATE);
  if (!state) {
    return false;
  }
  Tuple *start = dict_find(iter, MESSAGE_KEY_NAP_START);
  Tuple *elapsed = dict_find(iter, MESSAGE_KEY_NAP_ELAPSED);
  Nap before = *nap;
  *nap = (Nap){
    .start = start ? start->value->int32 : 0,
    .elapsed = elapsed ? elapsed->value->int32 : 0,
    .confirmed = (int32_t)now,
    .state = (uint8_t)state->value->int32,
  };
  if (nap->state >= NAP_STATE_COUNT || (nap->state == NAP_RUNNING && !start) ||
      (nap->state == NAP_PAUSED && !elapsed)) {
    nap->state = NAP_NONE;
  }
  save_if_needed(nap, &before);
  return true;
}

NapState nap_state(const Nap *nap, time_t now) {
  bool napping = nap->state == NAP_RUNNING || nap->state == NAP_PAUSED;
  return napping && now - nap->confirmed >= GONE_AFTER_S ? NAP_NONE : (NapState)nap->state;
}

bool nap_is_unconfirmed(const Nap *nap, time_t now) {
  return now - nap->confirmed >= UNCONFIRMED_AFTER_S;
}

int32_t nap_elapsed(const Nap *nap, time_t now) {
  int32_t seconds = nap->state == NAP_PAUSED ? nap->elapsed : (int32_t)now - nap->start;
  return seconds > 0 ? seconds : 0;
}

void nap_request_if_due(time_t now, int32_t interval) {
  if (s_last_request && now >= s_last_request && now - s_last_request < interval) {
    return;
  }
  DictionaryIterator *iter;
  // Busy with another request: the next minute tries again.
  if (app_message_outbox_begin(&iter) != APP_MSG_OK) {
    return;
  }
  dict_write_uint8(iter, MESSAGE_KEY_NAP_REQUEST, 1);
  if (app_message_outbox_send() == APP_MSG_OK) {
    s_last_request = now;
  }
}
