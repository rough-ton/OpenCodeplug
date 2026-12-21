const assert = require('assert');
const { VIEW_SCHEMAS } = require('../frontend/js/view-schemas.js');
const tt = require('../frontend/js/tooltips.js');

let n = 0;
function t(name, fn) { fn(); n++; console.log('ok - ' + name); }

t('every schema field has tooltip text', () => {
    const missing = [];
    Object.keys(VIEW_SCHEMAS).forEach(v => VIEW_SCHEMAS[v].sections.forEach(s => s.fields.forEach(f => {
        if (!tt.describe(v, f)) missing.push(v + '.' + f.path);
    })));
    assert.deepStrictEqual(missing, []);
});

t('no unused tooltip keys', () => {
    const used = new Set();
    Object.keys(VIEW_SCHEMAS).forEach(v => VIEW_SCHEMAS[v].sections.forEach(s => s.fields.forEach(f => {
        used.add(f.path); used.add(v + '.' + f.path);
    })));
    const unused = Object.keys(tt.TEXT).filter(k => !used.has(k));
    assert.deepStrictEqual(unused, []);
});

t('text has no em dashes', () => {
    Object.keys(tt.TEXT).forEach(k => assert(!/\u2014/.test(tt.TEXT[k]), k));
});

t('describe adds units and ranges', () => {
    const d = tt.describe('dtmf', { path: 'pre_time_ms', kind: 'int', min: 0, max: 100000 });
    assert(d.includes('Unit: ms.') && d.includes('Valid range: 0 to 100000.'), d);
    const w = tt.describe('optional-settings', { path: 'max_volume', kind: 'intor', word: 'Max', min: 1, max: 8 });
    assert(w.includes('"Max" is also allowed.'), w);
});

const fs = require('fs');
const channelHtml = fs.readFileSync(__dirname + '/../frontend/views/common-settings/channel.html', 'utf8');
const channelPaths = new Set();
(channelHtml.match(/\bF\('[^']+', '([^']+)'/g) || []).forEach(m => channelPaths.add(m.replace(/^F\('[^']+', '/, '').replace(/'$/, '')));
const staticBlock = channelHtml.slice(channelHtml.indexOf('var STATIC_TIPS'), channelHtml.indexOf('function addStaticTips'));
(staticBlock.match(/: '[a-z_.0-9]+'/g) || []).forEach(m => channelPaths.add(m.slice(3, -1)));

t('every channel dialog field has tooltip text', () => {
    assert(channelPaths.size > 40, 'found ' + channelPaths.size + ' channel paths');
    const missing = [...channelPaths].filter(p => !tt.describeChannel(p));
    assert.deepStrictEqual(missing, []);
});

t('no unused channel tooltip keys', () => {
    const unused = Object.keys(tt.CHANNEL).filter(k => !channelPaths.has(k));
    assert.deepStrictEqual(unused, []);
});

t('channel text has no em dashes', () => {
    Object.keys(tt.CHANNEL).forEach(k => assert(!/\u2014/.test(tt.CHANNEL[k]), k));
});

console.log(n + ' passed');
