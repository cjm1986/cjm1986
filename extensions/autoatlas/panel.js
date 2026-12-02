'use strict';
// 结果面板：列出双重打包项，点击“定位”在资源管理器中选中原图（只读）。
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const REASON = { unreachable: '依赖图中无引用的原图', direct_ref: '组件直接引用原纹理', path_kept: 'Bundle 保留原图', unknown: '原因不明' };
const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : (n / 1024).toFixed(1) + ' KB');

module.exports = Editor.Panel.define({
  template: `<div class="wrap"><div class="bar"><ui-button id="scan">检测最近一次构建</ui-button><ui-button id="cfg">只检查图集配置</ui-button><ui-button id="refresh">刷新</ui-button><ui-button id="open">打开报告目录</ui-button></div><div id="body">尚未检测</div></div>`,
  style: `.wrap{padding:8px;overflow:auto;height:100%;box-sizing:border-box}.bar{margin-bottom:8px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #444;padding:4px;text-align:left;font-size:12px;vertical-align:top}.w{color:#f0b429}.ok{color:#5bc07a}small{opacity:.75}`,
  $: { body: '#body', scan: '#scan', cfg: '#cfg', refresh: '#refresh', open: '#open' },
  methods: {
    async refresh() {
      const r = await Editor.Message.request('autoatlas', 'get-report');
      if (!r) { this.$.body.innerHTML = '尚未检测。构建后点击上方按钮，或在构建面板勾选“构建后检测”。'; return; }
      const act = r.items.filter((x) => x.coexist && !x.ignored);
      let h = `<p>引擎 ${esc(r.input.engineVersion || '未知')} · ${esc(r.input.platform || '-')} · ${esc(r.generatedAt ? new Date(r.generatedAt).toLocaleString() : '')}</p>`;
      if (!r.input.buildScanned) h += '<p>未检查构建，只列出图集。</p>';
      else if (!act.length && !r.coverage.complete) h += '<p class="w">⚠ 扫描不完整，无法确认是否存在双重打包</p>';
      else if (!act.length && r.items.some((x) => x.coexist)) h += `<p class="ok">✓ 没有未忽略的双重打包（已忽略 ${r.items.filter((x) => x.coexist).length} 项）</p>`;
      else if (!act.length) h += `<p class="ok">✓ 未发现双重打包（已入图集 ${r.summary.packed} 张）</p>`;
      else h += `<p class="w">⚠ ${act.length} 张图片原图共存 ${kb(act.reduce((s, x) => s + x.bytes, 0))}（可移除性未验证，修改后请重新构建复查）</p>`;
      if (!r.coverage.complete) h += `<p class="w">扫描不完整：${esc(r.coverage.reasons.slice(0, 3).join('；'))}</p>`;
      if (act.length) {
        h += '<table><tr><th>图片</th><th>原图共存</th><th>原因</th><th>位置 / 建议</th><th></th></tr>';
        for (const it of act) {
          const locs = it.locations.filter((l) => l.target !== 'spriteFrame').map((l) => `${esc(l.file)} › ${esc(l.nodePath || '')} › ${esc(l.component)}.${esc(l.field)}`).join('<br>');
          h += `<tr><td>${esc(it.id)}<br><small>${esc(it.atlas || '')}</small></td><td>${kb(it.bytes)}</td><td>${esc(REASON[it.reasons[0]] || it.reasons[0])}<br><small>共存证据 ${esc(it.evidence)} · 原因证据 ${esc(it.causeEvidence || '-')}</small></td><td>${locs ? locs + '<br>' : ''}<small>${esc(it.actions[0] || '')}</small></td><td>${it.uuid ? `<ui-button data-u="${esc(it.uuid)}">定位</ui-button>` : ''}</td></tr>`;
        }
        h += '</table>';
      }
      h += '<p><small>完整报告与可贴论坛的脱敏版在工程的 autoatlas-report/ 目录。工具不会修改任何资源。</small></p>';
      this.$.body.innerHTML = h;
      for (const b of this.$.body.querySelectorAll('ui-button[data-u]')) b.addEventListener('confirm', () => Editor.Message.request('autoatlas', 'locate', b.getAttribute('data-u')));
    }
  },
  listeners: {},
  ready() {
    this.$.scan.addEventListener('confirm', async () => { await Editor.Message.request('autoatlas', 'run-latest'); this.refresh(); });
    this.$.cfg.addEventListener('confirm', async () => { await Editor.Message.request('autoatlas', 'run-project'); this.refresh(); });
    this.$.refresh.addEventListener('confirm', () => this.refresh());
    this.$.open.addEventListener('confirm', () => Editor.Message.request('autoatlas', 'open-report-dir'));
    this.refresh();
  },
  close() {}
});
