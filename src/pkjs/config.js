// Builds the PTW1 settings page as a self-contained data: URL.
// Written in ES5 so it runs in every PebbleKit JS runtime.

var STYLES = [
  { value: 0, label: 'Classic' },
  { value: 1, label: 'Minimal' },
  { value: 2, label: 'Bold' }
];

var THEMES = [
  { value: 0, label: 'Dark' },
  { value: 1, label: 'Light' }
];

// Pebble 64-color palette entries (GColor ARGB8: aarrggbb, 2 bits per channel).
var ACCENTS = [
  { value: 0xDB, label: 'Picton Blue' },
  { value: 0xCB, label: 'Vivid Cerulean' },
  { value: 0xCF, label: 'Cyan' },
  { value: 0xEE, label: 'Mint Green' },
  { value: 0xCC, label: 'Green' },
  { value: 0xFC, label: 'Yellow' },
  { value: 0xF8, label: 'Chrome Yellow' },
  { value: 0xF4, label: 'Orange' },
  { value: 0xF0, label: 'Red' },
  { value: 0xF7, label: 'Shocking Pink' },
  { value: 0xE3, label: 'Vivid Violet' },
  { value: 0xEA, label: 'Light Gray' }
];

var SLOT_KINDS = [
  { value: 0, label: 'Empty' },
  { value: 1, label: 'Date' },
  { value: 2, label: 'Battery warning' }
];

function argbToCss(argb) {
  var r = ((argb >> 4) & 3) * 85;
  var g = ((argb >> 2) & 3) * 85;
  var b = (argb & 3) * 85;
  return 'rgb(' + r + ',' + g + ',' + b + ')';
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function radios(name, options, current) {
  return options.map(function (o) {
    return '<label class="opt"><input type="radio" name="' + name + '" value="' + o.value + '"' +
      (o.value === current ? ' checked' : '') + '><span>' + escapeHtml(o.label) + '</span></label>';
  }).join('');
}

function select(name, options, current) {
  return '<select name="' + name + '">' + options.map(function (o) {
    return '<option value="' + o.value + '"' + (o.value === current ? ' selected' : '') + '>' +
      escapeHtml(o.label) + '</option>';
  }).join('') + '</select>';
}

function swatches(current) {
  return ACCENTS.map(function (o) {
    return '<label class="sw" title="' + escapeHtml(o.label) + '">' +
      '<input type="radio" name="ACCENT" value="' + o.value + '"' + (o.value === current ? ' checked' : '') + '>' +
      '<span style="background:' + argbToCss(o.value) + '"></span></label>';
  }).join('');
}

function thresholds(current) {
  var opts = [];
  for (var v = 5; v <= 50; v += 5) {
    opts.push({ value: v, label: v + '%' });
  }
  return select('BATT_THRESHOLD', opts, current);
}

var CSS =
  'body{margin:0;padding:16px;background:#111;color:#eee;font:16px -apple-system,Roboto,sans-serif}' +
  'h1{font-size:22px;margin:0 0 16px}' +
  'h2{font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:#8af;margin:24px 0 8px}' +
  '.card{background:#1c1c1c;border-radius:12px;padding:12px}' +
  '.opt{display:inline-flex;align-items:center;margin:4px 16px 4px 0}' +
  '.opt input{margin-right:6px}' +
  '.row{display:flex;justify-content:space-between;align-items:center;padding:8px 0}' +
  '.row+.row{border-top:1px solid #2a2a2a}' +
  'select{font-size:16px;background:#2a2a2a;color:#eee;border:0;border-radius:8px;padding:6px 8px}' +
  '.sw{display:inline-block;margin:4px}' +
  '.sw input{display:none}' +
  '.sw span{display:block;width:36px;height:36px;border-radius:50%;border:3px solid transparent}' +
  '.sw input:checked+span{border-color:#fff}' +
  '.note{color:#888;font-size:13px;margin-top:6px}' +
  'button{display:block;width:100%;margin:28px 0 8px;padding:14px;font-size:17px;font-weight:600;' +
  'color:#000;background:#5af;border:0;border-radius:12px}';

var SCRIPT =
  'function val(n){var e=document.querySelector("[name="+n+"]:checked")||document.querySelector("select[name="+n+"]");' +
  'return e?parseInt(e.value,10):undefined}' +
  'document.getElementById("save").addEventListener("click",function(){' +
  'var keys=["STYLE","THEME","ACCENT","SLOT3","SLOT6","SLOT9","BATT_THRESHOLD"],out={};' +
  'keys.forEach(function(k){var v=val(k);if(v!==undefined&&!isNaN(v))out[k]=v});' +
  'var m=/[?&]return_to=([^&]*)/.exec(location.search);' +
  'var base=m?decodeURIComponent(m[1]):"pebblejs://close#";' +
  'document.location=base+encodeURIComponent(JSON.stringify(out))});';

function html(s) {
  return '<!DOCTYPE html><html><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>PTW1 settings</title><style>' + CSS + '</style></head><body>' +
    '<h1>PTW1</h1>' +
    '<h2>Look</h2><div class="card">' + radios('STYLE', STYLES, s.STYLE) + '</div>' +
    '<h2>Accent color</h2><div class="card">' + swatches(s.ACCENT) +
    '<div class="note">Used for the minute hand and the weekday.</div></div>' +
    '<h2>Background</h2><div class="card">' + radios('THEME', THEMES, s.THEME) + '</div>' +
    '<h2>Complications</h2><div class="card">' +
    '<div class="row"><span>3 o\'clock</span>' + select('SLOT3', SLOT_KINDS, s.SLOT3) + '</div>' +
    '<div class="row"><span>6 o\'clock</span>' + select('SLOT6', SLOT_KINDS, s.SLOT6) + '</div>' +
    '<div class="row"><span>9 o\'clock</span>' + select('SLOT9', SLOT_KINDS, s.SLOT9) + '</div>' +
    '</div>' +
    '<h2>Battery warning</h2><div class="card">' +
    '<div class="row"><span>Show at or below</span>' + thresholds(s.BATT_THRESHOLD) + '</div>' +
    '<div class="note">Turns red at 10% or below.</div></div>' +
    '<button id="save">Save</button>' +
    '<script>' + SCRIPT + '</script></body></html>';
}

module.exports = {
  ACCENTS: ACCENTS,
  html: html,
  url: function (settings) {
    return 'data:text/html;charset=utf-8,' + encodeURIComponent(html(settings));
  }
};
