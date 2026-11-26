(function () {
  'use strict';

  var DATA = window.DATA;
  var ITEMS = DATA.items;
  var BLOCKS = DATA.blocks;
  var ORDER = DATA.order;
  var BLOCK_MAP = {};
  BLOCKS.forEach(function (b) { BLOCK_MAP[b.id] = b; });

  var LAYER_NAME = { l1: '字词标点', l2: '表达建议', l3: '事实存疑' };
  var STORE_KEY = 'editor-proofread:' + DATA.dataVersion;

  var state = {
    manualBlocks: new Set(),
    undoStack: [],
    resolutions: {},
    filter: 'all',
    activeItem: null,
    dirty: false,
    restored: false,
    submitted: false,
    draftSavedAt: '',
  };
  var review = null;
  var draftTimer = null;
  var statusTimer = null;
  var toastTimer = null;
  var activePopoverTarget = null;

  function $(id) { return document.getElementById(id); }
  function docNode() { return $('doc'); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }
  function cssEscape(value) {
    if (window.CSS && CSS.escape) return CSS.escape(String(value));
    return String(value).replace(/["\\]/g, '\\$&');
  }
  function truncate(value, size) {
    var text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    return text.length > size ? text.slice(0, size) + '…' : text;
  }
  function itemOf(id) { return ITEMS[id] || null; }
  function blockOf(id) { return BLOCK_MAP[id] || null; }

  function tokenHtml(kind, id, text) {
    return '<span class="ai-' + kind + '" data-ai-id="' + esc(id) + '" data-kind="' + kind
      + '" contenteditable="false" role="button" tabindex="0" autocomplete="off">' + esc(text) + '</span>';
  }

  function runsHtml(runs) {
    var html = '';
    (runs || []).forEach(function (run) {
      if (run.i) { html += tokenHtml('ins', run.i, run.t); return; }
      if (run.d) { html += tokenHtml('del', run.d, run.t); return; }
      var text = esc(run.t);
      (run.x || []).forEach(function (ctxId) {
        text = '<span class="ai-check" data-ai-id="' + esc(ctxId) + '" data-kind="check"'
          + ' contenteditable="false" role="button" tabindex="0">' + text + '</span>';
      });
      html += text;
    });
    return html;
  }

  function tableHtml(block) {
    var rows = block.rows || [];
    var thead = '';
    var tbody = '';
    rows.forEach(function (row, rIdx) {
      if (row.isSep) return;
      var cellTag = rIdx === 0 ? 'th' : 'td';
      var rowHtml = '<tr>' + (row.cells || []).map(function (cell, cIdx) {
        return '<' + cellTag + ' data-row-index="' + rIdx + '" data-cell-index="' + cIdx + '">'
          + runsHtml(cell.runs) + '</' + cellTag + '>';
      }).join('') + '</tr>';
      if (rIdx === 0) thead += rowHtml;
      else tbody += rowHtml;
    });
    return '<table class="doc-table" data-block-id="' + esc(block.id) + '" data-kind="table">'
      + (thead ? '<thead>' + thead + '</thead>' : '')
      + (tbody ? '<tbody>' + tbody + '</tbody>' : '')
      + '</table>';
  }

  function blockHtml(block) {
    if (block.kind === 'hr') {
      return '<div class="doc-divider" contenteditable="false" data-block-id="' + esc(block.id) + '" data-kind="hr">◆</div>';
    }
    if (block.kind === 'code') {
      var langLabel = block.lang ? '<span class="doc-code-lang">' + esc(block.lang) + '</span>' : '';
      return '<pre class="doc-code" contenteditable="false" data-block-id="' + esc(block.id) + '" data-kind="code">'
        + langLabel + '<code>' + esc(block.code || '') + '</code></pre>';
    }
    if (block.kind === 'image') {
      var caption = block.alt ? '<figcaption>' + esc(block.alt) + '</figcaption>' : '';
      return '<figure class="doc-img" contenteditable="false" data-block-id="' + esc(block.id) + '" data-kind="image">'
        + '<img src="' + esc(block.src) + '" alt="' + esc(block.alt || '') + '" loading="lazy">'
        + caption + '</figure>';
    }
    if (block.kind === 'table') {
      return tableHtml(block);
    }
    if (block.kind === 'li') {
      var level = Math.min(4, Math.floor((block.indent || 0) / 2));
      var marker = block.ordered ? esc(block.marker || '1.') : '·';
      return '<div class="doc-li" data-block-id="' + esc(block.id) + '" data-kind="li"'
        + ' data-indent-level="' + level + '" data-marker="' + marker + '">'
        + runsHtml(block.runs) + '</div>';
    }
    var tag = /^h[1-6]$/.test(block.kind) ? block.kind : block.kind === 'quote' ? 'blockquote' : 'p';
    return '<' + tag + ' data-block-id="' + esc(block.id) + '" data-kind="' + esc(block.kind) + '">'
      + runsHtml(block.runs) + '</' + tag + '>';
  }

  function renderHead() {
    var article = DATA.article;
    $('docTitle').textContent = article.title;
    document.title = '校对 · ' + article.title;
  }

  function renderDoc() {
    docNode().innerHTML = BLOCKS.map(blockHtml).join('');
  }

  /* ------------------------------------------------------------- 理由浮卡（纯文字无按钮） */

  function showPopover(target) {
    var pop = $('reasonPopover');
    if (!pop || !target) return;
    var id = target.getAttribute('data-ai-id');
    var item = itemOf(id);
    if (!item) return;
    activePopoverTarget = target;

    var layerTitle = LAYER_NAME[item.layer] || '';
    var head = '<div class="rp-head"><i class="rp-dot ' + esc(item.layer) + '"></i><span>'
      + esc(layerTitle + (item.tag ? ' · ' + item.tag : '')) + '</span></div>';
    var body = '';
    var dir = '';
    if (item.layer === 'l3') {
      body = '<div class="rp-body">' + esc(item.reason || '') + '</div>';
      if (item.direction) dir = '<div class="rp-dir">核查方向：' + esc(item.direction) + '</div>';
    } else {
      var fallback = target.classList.contains('ai-ins') ? '点击绿色采纳修改' : '点击红色保留原文';
      body = '<div class="rp-body">' + esc(item.note || fallback) + '</div>';
    }
    pop.innerHTML = head + body + dir;
    pop.hidden = false;

    var rect = target.getBoundingClientRect();
    var popRect = pop.getBoundingClientRect();
    var top = rect.top - popRect.height - 8;
    if (top < 8) top = rect.bottom + 8;
    var left = rect.left + (rect.width - popRect.width) / 2;
    left = Math.max(12, Math.min(left, window.innerWidth - popRect.width - 12));
    pop.style.top = Math.round(top) + 'px';
    pop.style.left = Math.round(left) + 'px';
  }

  function hidePopover() {
    var pop = $('reasonPopover');
    if (pop) pop.hidden = true;
    activePopoverTarget = null;
  }

  /* ------------------------------------------------------------- 状态 */

  function liveSpans(id) {
    return Array.prototype.slice.call(docNode().querySelectorAll('[data-ai-id="' + cssEscape(id) + '"]'));
  }
  function blockOfSpan(span) {
    return span && span.closest ? span.closest('[data-block-id]') : null;
  }
  function itemState(id) {
    var item = itemOf(id);
    if (!item) return 'pending';
    var spans = liveSpans(id);
    if (item.layer === 'l3') {
      if (!spans.length) return 'manual';
      return spans.some(function (span) { return span.getAttribute('data-checked') === '1'; }) ? 'check' : 'pending';
    }
    if (!spans.length) {
      if (state.resolutions[id] === 'accept') return 'accepted';
      if (state.resolutions[id] === 'reject') return 'rejected';
      return 'manual';
    }
    return 'pending';
  }
  function stateLabel(id) {
    var item = itemOf(id);
    var value = itemState(id);
    if (value === 'accepted') return '已改';
    if (value === 'rejected') return '保留';
    if (value === 'manual') return '手改';
    if (value === 'check') return '要查证';
    return item && item.layer === 'l3' ? '待查' : '未选';
  }
  function revisionIds() {
    return ORDER.filter(function (id) { return itemOf(id) && itemOf(id).layer !== 'l3'; });
  }
  function acceptedIds() {
    return revisionIds().filter(function (id) { return itemState(id) === 'accepted'; });
  }
  function rejectedIds() {
    return revisionIds().filter(function (id) { return itemState(id) === 'rejected'; });
  }
  function untouchedIds() {
    return revisionIds().filter(function (id) {
      return itemState(id) === 'pending';
    });
  }
  function checkedL3() {
    return ORDER.filter(function (id) {
      var item = itemOf(id);
      return item && item.layer === 'l3' && itemState(id) === 'check';
    });
  }

  /* ------------------------------------------------------------- 清单 / 底栏 */

  function renderRail() {
    var rail = $('rail');
    var scroll = rail.scrollTop;
    var html = '';
    ['l1', 'l2', 'l3'].forEach(function (layer) {
      var ids = ORDER.filter(function (id) {
        if (itemOf(id).layer !== layer) return false;
        if (state.filter !== 'all' && state.filter !== layer) return false;
        return true;
      });
      if (!ids.length) return;
      var groupCount = layer === 'l3'
        ? ids.filter(function (id) { return itemState(id) === 'check'; }).length
        : ids.filter(function (id) { return itemState(id) === 'accepted'; }).length;
      html += '<div class="rail-group">';
      html += '<div class="rail-group-head"><i class="rail-dot ' + layer + '"></i>'
        + LAYER_NAME[layer] + '<span class="n">' + groupCount + '/' + ids.length + '</span></div>';
      ids.forEach(function (id) {
        var item = itemOf(id);
        var value = itemState(id);
        var snippet = item.layer === 'l3' ? item.context : item.before;
        var classes = 'rail-row' + (value === 'accepted' || value === 'rejected' ? ' done' : '')
          + (value === 'rejected' ? ' rejected' : '')
          + (state.activeItem === id ? ' active' : '');
        html += '<button class="' + classes + '" data-rail-id="' + esc(id) + '">'
          + '<i class="rail-dot ' + layer + '"></i>'
          + '<span class="rail-main"><span class="rail-tag">' + esc(item.tag || LAYER_NAME[layer]) + '</span>'
          + '<span class="rail-snippet">' + esc(truncate(snippet, 30)) + '</span></span>'
          + '<span class="rail-status ' + (value === 'rejected' ? 'rejected' : value === 'accepted' ? 'accepted' : value === 'check' ? 'check' : 'pending') + '">'
          + esc(stateLabel(id)) + '</span></button>';
      });
      html += '</div>';
    });
    if (!html) html = '<p class="rail-empty">这一类没有条目。</p>';
    $('railList').innerHTML = html;
    $('railCount').textContent = acceptedIds().length + '/' + revisionIds().length;
    rail.scrollTop = scroll;
  }

  function renderFooter() {
    var totalRevs = revisionIds().length;
    var accepted = acceptedIds().length;
    var l3Total = ORDER.filter(function (id) { return itemOf(id).layer === 'l3'; }).length;
    var checked = checkedL3().length;
    var manual = state.manualBlocks.size;
    var html = '已采纳 <b>' + accepted + '/' + totalRevs + '</b>'
      + '<span class="check">事实核查 <b>' + checked + '/' + l3Total + '</b></span>';
    if (manual) html += '<span class="optional">手改 <b>' + manual + '</b> 处</span>';
    $('footStats').innerHTML = html;
  }

  function updateStatusNow() {
    renderRail();
    renderFooter();
  }
  function scheduleStatus() {
    clearTimeout(statusTimer);
    statusTimer = setTimeout(updateStatusNow, 120);
  }

  /* ------------------------------------------------------------- 编辑 / 应用 */

  function pushUndo(entry) {
    state.undoStack.push(entry);
    if (state.undoStack.length > 20) state.undoStack.shift();
    updateUndoButton();
  }
  function updateUndoButton() {
    var button = $('undoBtn');
    button.disabled = state.undoStack.length === 0;
    button.setAttribute('aria-label', state.undoStack.length ? '撤销上一步点选' : '没有可撤销的点选');
  }
  function unwrap(node) {
    var parent = node.parentNode;
    while (node.firstChild) parent.insertBefore(node.firstChild, node);
    parent.removeChild(node);
  }
  function removeNodes(nodes) {
    nodes.forEach(function (node) { if (node.parentNode) node.parentNode.removeChild(node); });
  }
  function unwrapNodes(nodes) {
    nodes.slice().forEach(function (node) { if (node.parentNode) unwrap(node); });
  }

  function applyItem(id, mode) {
    var item = itemOf(id);
    if (!item) return;
    if (item.layer === 'l3') { toggleCheck(id); return; }
    var spans = liveSpans(id);
    if (!spans.length) return;
    hidePopover();
    var dels = spans.filter(function (span) { return span.classList.contains('ai-del'); });
    var inss = spans.filter(function (span) { return span.classList.contains('ai-ins'); });

    var beforeBlocks = {};
    var blockIds = [];
    spans.forEach(function (span) {
      var blk = blockOfSpan(span);
      if (blk && blk.dataset.blockId && !beforeBlocks[blk.dataset.blockId]) {
        blockIds.push(blk.dataset.blockId);
        beforeBlocks[blk.dataset.blockId] = blk.innerHTML;
      }
    });
    var delHtml = dels.map(function (n) { return n.outerHTML; }).join('');
    var insHtml = inss.map(function (n) { return n.outerHTML; }).join('');
    var chosenText = (mode === 'reject' ? dels : inss).map(function (n) { return n.textContent || ''; }).join('');
    var prevResolution = state.resolutions[id];

    var caretTarget = mode === 'reject'
      ? (dels.length ? dels[dels.length - 1] : inss[inss.length - 1])
      : (inss.length ? inss[inss.length - 1] : dels[dels.length - 1]);
    var marker = null;
    if (caretTarget && caretTarget.parentNode) {
      marker = document.createElement('span');
      marker.setAttribute('data-caret-marker', '1');
      caretTarget.parentNode.insertBefore(marker, caretTarget.nextSibling);
    }
    if (mode === 'reject') {
      removeNodes(inss);
      unwrapNodes(dels);
      state.resolutions[id] = 'reject';
    } else {
      removeNodes(dels);
      unwrapNodes(inss);
      state.resolutions[id] = 'accept';
    }
    if (marker && marker.parentNode) {
      var caretRange = document.createRange();
      caretRange.setStartBefore(marker);
      caretRange.collapse(true);
      var caretSelection = window.getSelection();
      caretSelection.removeAllRanges();
      caretSelection.addRange(caretRange);
      docNode().focus();
      marker.parentNode.removeChild(marker);
    }

    var afterBlocks = {};
    blockIds.forEach(function (bId) {
      var blk = docNode().querySelector('[data-block-id="' + cssEscape(bId) + '"]');
      if (blk) afterBlocks[bId] = blk.innerHTML;
    });
    pushUndo({
      kind: 'revision',
      id: id,
      prevResolution: prevResolution,
      beforeBlocks: beforeBlocks,
      afterBlocks: afterBlocks,
      chosenText: chosenText,
      pairHtml: delHtml + insHtml,
    });

    state.activeItem = id;
    markDirty();
    updateStatusNow();
    toast(mode === 'reject' ? '已保留原文' : '已采纳修改');
  }

  function toggleCheck(id) {
    var spans = liveSpans(id);
    if (!spans.length) return;
    hidePopover();
    var checked = spans.some(function (span) { return span.getAttribute('data-checked') === '1'; });
    pushUndo({ kind: 'check', id: id, prevChecked: checked });
    spans.forEach(function (span) {
      if (checked) span.removeAttribute('data-checked');
      else span.setAttribute('data-checked', '1');
    });
    state.activeItem = id;
    markDirty();
    updateStatusNow();
    toast(checked ? '已取消查证' : '已标记为要查证');
  }

  function restorePairInEditedBlock(block, chosenText, pairHtml) {
    if (!chosenText) return false;
    var walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, null);
    var node;
    while ((node = walker.nextNode())) {
      if (node.parentElement && node.parentElement.closest('[data-ai-id]')) continue;
      var idx = node.nodeValue.indexOf(chosenText);
      if (idx >= 0) {
        var before = document.createTextNode(node.nodeValue.slice(0, idx));
        var after = document.createTextNode(node.nodeValue.slice(idx + chosenText.length));
        var temp = document.createElement('span');
        temp.innerHTML = pairHtml;
        var parent = node.parentNode;
        parent.insertBefore(before, node);
        while (temp.firstChild) parent.insertBefore(temp.firstChild, node);
        parent.insertBefore(after, node);
        parent.removeChild(node);
        return true;
      }
    }
    return false;
  }

  function undo() {
    var snapshot = state.undoStack.pop();
    if (!snapshot) return;
    hidePopover();
    if (snapshot.kind === 'check') {
      liveSpans(snapshot.id).forEach(function (span) {
        if (snapshot.prevChecked) span.setAttribute('data-checked', '1');
        else span.removeAttribute('data-checked');
      });
    } else if (snapshot.kind === 'revision') {
      var restoredAny = true;
      Object.keys(snapshot.beforeBlocks).forEach(function (bId) {
        var blk = docNode().querySelector('[data-block-id="' + cssEscape(bId) + '"]');
        if (!blk) return;
        if (blk.innerHTML === snapshot.afterBlocks[bId]) {
          blk.innerHTML = snapshot.beforeBlocks[bId];
        } else {
          if (!restorePairInEditedBlock(blk, snapshot.chosenText, snapshot.pairHtml)) restoredAny = false;
        }
      });
      if (!restoredAny) {
        updateUndoButton();
        toast('该处已被手改，未覆盖手改内容');
        return;
      }
      if (snapshot.prevResolution === undefined) delete state.resolutions[snapshot.id];
      else state.resolutions[snapshot.id] = snapshot.prevResolution;
    }
    updateUndoButton();
    markDirty();
    updateStatusNow();
    toast('已撤销上一步点选');
  }

  function currentBlockId() {
    var selection = window.getSelection();
    if (selection && selection.rangeCount) {
      var node = selection.anchorNode;
      var element = node && (node.nodeType === 1 ? node : node.parentElement);
      var block = element && element.closest ? element.closest('[data-block-id]') : null;
      if (block) return block.dataset.blockId;
    }
    return null;
  }
  function markManualBlock() {
    var id = currentBlockId();
    if (!id) return;
    var block = docNode().querySelector('[data-block-id="' + cssEscape(id) + '"]');
    if (!block) return;
    if (!state.manualBlocks.has(id)) {
      state.manualBlocks.add(id);
      scheduleStatus();
    }
  }

  /* ------------------------------------------------------------- 定位 */

  function focusItem(id) {
    var item = itemOf(id);
    if (!item) return;
    var span = liveSpans(id)[0];
    var blockId = span ? blockOfSpan(span).dataset.blockId : item.blocks[0];
    var block = blockId ? docNode().querySelector('[data-block-id="' + cssEscape(blockId) + '"]') : null;
    if (!block) return;
    state.activeItem = id;
    renderRail();
    var workspace = $('workspace');
    var workspaceRect = workspace.getBoundingClientRect();
    var blockRect = block.getBoundingClientRect();
    var delta = blockRect.top - (workspaceRect.top + workspaceRect.height * 0.34);
    if (Math.abs(delta) > 8) workspace.scrollTo({ top: workspace.scrollTop + delta, behavior: 'smooth' });
    block.classList.remove('doc-flash');
    void block.offsetWidth;
    block.classList.add('doc-flash');
    setTimeout(function () { block.classList.remove('doc-flash'); }, 1000);
    if (span) {
      liveSpans(id).forEach(function (node) { node.classList.add('is-focus'); });
      setTimeout(function () {
        liveSpans(id).forEach(function (node) { node.classList.remove('is-focus'); });
      }, 1300);
    }
    if (window.innerWidth <= 680) closeRail();
  }

  /* ------------------------------------------------------------- 草稿 / 提示 */

  function toast(text) {
    var node = $('toast');
    node.textContent = text;
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.classList.remove('show'); }, 2200);
  }
  function setNotice(text) {
    var node = $('notice');
    if (!node) return;
    if (!text) { node.hidden = true; node.textContent = ''; return; }
    node.textContent = text;
    node.hidden = false;
  }
  function showCopyFallback(visible) {
    var btn = $('copyBtn');
    if (btn) btn.hidden = !visible;
  }
  function updateSaveState(kind) {
    var dot = $('saveDot');
    var label = $('saveState');
    dot.className = 'save-dot';
    if (kind === 'offline') { label.textContent = '离线草稿'; showCopyFallback(true); }
    else if (kind === 'connecting') { dot.classList.add('dirty'); label.textContent = '连接中…'; }
    else if (kind === 'connected') { label.textContent = '已自动保存'; showCopyFallback(false); }
    else if (kind === 'saving') { dot.classList.add('dirty'); label.textContent = '保存中…'; }
    else if (kind === 'saved') { dot.classList.add('saved'); label.textContent = '已自动保存'; }
    else if (kind === 'local') { dot.classList.add('saved'); label.textContent = '已自动保存'; }
    else if (kind === 'restored') { dot.classList.add('saved'); label.textContent = '已恢复草稿'; }
    else if (kind === 'error') { dot.classList.add('error'); label.textContent = '保存失败'; showCopyFallback(true); }
    else if (kind === 'submitted') { dot.classList.add('saved'); label.textContent = '已提交'; }
  }

  function snapshot() {
    var clone = docNode().cloneNode(true);
    clone.querySelectorAll('.is-focus, .doc-flash, [data-caret-marker]').forEach(function (node) {
      node.classList.remove('is-focus', 'doc-flash');
      if (node.hasAttribute('data-caret-marker')) node.parentNode.removeChild(node);
    });
    return {
      dataVersion: DATA.dataVersion,
      html: clone.innerHTML,
      manualBlocks: Array.from(state.manualBlocks),
      resolutions: Object.assign({}, state.resolutions),
      saved_at: new Date().toISOString(),
    };
  }
  function applyDraft(saved) {
    if (!saved || saved.dataVersion !== DATA.dataVersion || typeof saved.html !== 'string') return false;
    docNode().innerHTML = sanitizeHtml(saved.html);
    state.manualBlocks = new Set(Array.isArray(saved.manualBlocks) ? saved.manualBlocks : []);
    state.resolutions = Object.assign({}, saved.resolutions || {});
    state.undoStack = [];
    state.draftSavedAt = saved.saved_at || '';
    updateUndoButton();
    updateStatusNow();
    state.restored = true;
    return true;
  }
  function sanitizeHtml(html) {
    try {
      var parsed = new DOMParser().parseFromString('<div id="root">' + html + '</div>', 'text/html');
      var root = parsed.getElementById('root');
      if (!root) return '';
      root.querySelectorAll('script,iframe,object,embed,link,style,meta').forEach(function (node) { node.remove(); });
      root.querySelectorAll('*').forEach(function (node) {
        Array.prototype.slice.call(node.attributes).forEach(function (attribute) {
          if (/^on/i.test(attribute.name)) node.removeAttribute(attribute.name);
          if ((attribute.name === 'href' || attribute.name === 'src') && /^\s*javascript:/i.test(attribute.value)) {
            node.removeAttribute(attribute.name);
          }
        });
      });
      return root.innerHTML;
    } catch (error) {
      return '';
    }
  }
  function markDirty() {
    state.dirty = true;
    state.submitted = false;
    updateSaveState('saving');
    clearTimeout(draftTimer);
    draftTimer = setTimeout(persistDraft, 600);
  }
  function persistDraft() {
    var saved = snapshot();
    if (review && review.capabilities && review.capabilities.indexOf('draft') >= 0) {
      review.draft(saved).then(function () {
        state.dirty = false;
        state.draftSavedAt = saved.saved_at;
        updateSaveState(state.submitted ? 'submitted' : 'saved');
      }, function () { updateSaveState('error'); });
      return;
    }
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify(saved));
      state.dirty = false;
      state.draftSavedAt = saved.saved_at;
      updateSaveState('local');
    } catch (error) { updateSaveState('error'); }
  }
  function restoreLocalDraft() {
    try {
      var saved = JSON.parse(sessionStorage.getItem(STORE_KEY) || 'null');
      if (applyDraft(saved)) return true;
    } catch (error) { /* ignore */ }
    return false;
  }
  function restoreHostDraft() {
    if (!review || !review.capabilities || review.capabilities.indexOf('draft') < 0) return;
    review.readText('review-draft.json', { optional: true }).then(function (text) {
      if (!text) return;
      var saved = JSON.parse(text);
      if (!state.draftSavedAt || (saved.saved_at && saved.saved_at > state.draftSavedAt)) {
        if (applyDraft(saved)) {
          setNotice('已恢复上次未提交的草稿。');
          updateSaveState('restored');
        }
      }
    }, function () { /* no draft */ });
  }

  /* ------------------------------------------------------------- 序列化 / 提交 */

  function textOf(node) {
    var out = '';
    Array.prototype.forEach.call(node.childNodes, function (child) {
      if (child.nodeType === 3) out += child.nodeValue;
      else if (child.nodeType === 1) {
        if (child.tagName === 'BR') out += '\n';
        else out += textOf(child);
      }
    });
    return out;
  }

  function resolveClone(clone) {
    ORDER.forEach(function (id) {
      var item = itemOf(id);
      var reds = Array.prototype.slice.call(clone.querySelectorAll('.ai-del[data-ai-id="' + cssEscape(id) + '"]'));
      var greens = Array.prototype.slice.call(clone.querySelectorAll('.ai-ins[data-ai-id="' + cssEscape(id) + '"]'));
      var checks = Array.prototype.slice.call(clone.querySelectorAll('.ai-check[data-ai-id="' + cssEscape(id) + '"]'));
      if (item.layer === 'l3') {
        unwrapNodes(checks);
        return;
      }
      if (reds.length) unwrapNodes(reds);
      if (greens.length) removeNodes(greens);
    });
    clone.querySelectorAll('.ai-del,.ai-check').forEach(function (node) { unwrap(node); });
    clone.querySelectorAll('.ai-ins').forEach(function (node) { node.remove(); });
  }

  function serializeTable(node, origBlock) {
    var trs = Array.prototype.slice.call(node.querySelectorAll('tr'));
    if (!trs.length) return origBlock ? (origBlock.rows || []).map(function (r) { return r.raw; }).join('\n') : '';
    var origRows = origBlock && origBlock.rows ? origBlock.rows : [];
    var sepRow = origRows.filter(function (r) { return r.isSep; })[0];
    var outLines = [];
    trs.forEach(function (tr, domIdx) {
      var cells = Array.prototype.slice.call(tr.querySelectorAll('th,td'));
      var cellTexts = cells.map(function (c) { return textOf(c).replace(/\u00a0/g, ' ').trim(); });
      var rowIdxAttr = tr.querySelector('[data-row-index]') ? Number(tr.querySelector('[data-row-index]').getAttribute('data-row-index')) : (domIdx === 0 ? 0 : domIdx + 1);
      var origRow = origRows[rowIdxAttr];
      if (origRow && !origRow.isSep && origRow.cells && origRow.cells.length === cellTexts.length
        && origRow.cells.every(function (c, i) { return c.origText === cellTexts[i]; })) {
        outLines.push(origRow.raw);
      } else {
        outLines.push('| ' + cellTexts.join(' | ') + ' |');
      }
      if (domIdx === 0) {
        if (sepRow) outLines.push(sepRow.raw);
        else outLines.push('| ' + cellTexts.map(function () { return '---'; }).join(' | ') + ' |');
      }
    });
    return outLines.join('\n');
  }

  function serializeDoc(clone) {
    var entries = [];
    var seenIds = {};
    Array.prototype.forEach.call(clone.childNodes, function (node) {
      if (node.nodeType === 3) {
        var rawText = node.nodeValue.replace(/\u00a0/g, ' ').trim();
        if (rawText) entries.push({ kind: 'p', md: rawText, sep: '\n\n' });
        return;
      }
      if (node.nodeType !== 1) return;
      var blockId = node.dataset && node.dataset.blockId;
      var origBlock = blockId ? blockOf(blockId) : null;
      var isFirstVisit = Boolean(blockId && !seenIds[blockId]);
      if (blockId) seenIds[blockId] = true;

      var sep = isFirstVisit && origBlock && origBlock.sepBefore !== undefined ? origBlock.sepBefore : null;
      var kind = (node.dataset && node.dataset.kind) || (origBlock && origBlock.kind) || 'p';

      if (kind === 'code' || node.classList.contains('doc-code')) {
        var codeMd = origBlock ? origBlock.raw : ('```\n' + textOf(node) + '\n```');
        entries.push({ kind: 'code', md: codeMd, sep: sep });
        return;
      }
      if (kind === 'image' || node.classList.contains('doc-img')) {
        if (origBlock) entries.push({ kind: 'image', md: origBlock.raw, sep: sep });
        return;
      }
      if (kind === 'hr' || node.classList.contains('doc-divider')) {
        entries.push({ kind: 'hr', md: origBlock ? origBlock.raw : '---', sep: sep });
        return;
      }
      if (kind === 'table' || node.tagName === 'TABLE') {
        var tblMd = serializeTable(node, origBlock);
        if (tblMd) entries.push({ kind: 'table', md: tblMd, sep: sep });
        return;
      }

      var text = textOf(node).replace(/\u00a0/g, ' ').trimEnd();
      if (!text.trim()) return;

      if (/^H[1-6]$/.test(node.tagName)) {
        var hPrefix = origBlock && origBlock.prefix && isFirstVisit ? origBlock.prefix : '#'.repeat(Number(node.tagName.slice(1))) + ' ';
        entries.push({ kind: node.tagName.toLowerCase(), md: hPrefix + text.trim(), sep: sep });
      } else if (node.tagName === 'BLOCKQUOTE') {
        var qPrefix = origBlock && origBlock.prefix ? origBlock.prefix : '> ';
        entries.push({ kind: 'quote', md: text.split('\n').map(function (line) { return qPrefix + line; }).join('\n'), sep: sep });
      } else if (node.classList && node.classList.contains('doc-li')) {
        var lPrefix = origBlock && origBlock.prefix ? origBlock.prefix : '- ';
        entries.push({ kind: 'li', md: lPrefix + text.trim(), sep: sep });
      } else {
        entries.push({ kind: 'p', md: text.trim(), sep: sep });
      }
    });

    if (!entries.length) return '';
    var out = entries[0].md;
    for (var i = 1; i < entries.length; i += 1) {
      var prev = entries[i - 1];
      var cur = entries[i];
      var joiner = cur.sep !== null && cur.sep !== undefined
        ? cur.sep
        : (prev.kind === 'li' && cur.kind === 'li' ? '\n' : '\n\n');
      out += joiner + cur.md;
    }
    return out + (DATA.article.trailingNewline || '');
  }

  function buildPayload() {
    var clone = docNode().cloneNode(true);
    resolveClone(clone);
    var finalText = serializeDoc(clone);
    var revs = revisionIds();
    var accepted = acceptedIds();
    var rejected = rejectedIds();
    var untouched = untouchedIds();
    var l3Ids = ORDER.filter(function (id) { return itemOf(id).layer === 'l3'; });
    var checked = checkedL3();
    var manualBlocks = Array.from(state.manualBlocks).filter(function (id) {
      return docNode().querySelector('[data-block-id="' + cssEscape(id) + '"]');
    });
    var hostKind = !review ? 'none' : (review.transport === 'postMessage' ? 'dsh' : 'local');
    return {
      contract: 'editor-decisions/3',
      article: DATA.article,
      submitted_at: new Date().toISOString(),
      page: { host: hostKind, pre_check: false },
      final_text: finalText,
      l3_find: checked,
      default_accepted: false,
      accepted_changes: accepted,
      rejected_changes: rejected,
      untouched_changes: untouched,
      manual_blocks: manualBlocks,
      stats: {
        total_revisions: revs.length,
        accepted: accepted.length,
        rejected: rejected.length,
        untouched: untouched.length,
        l3_total: l3Ids.length,
        l3_checked: checked.length,
        manual_blocks: manualBlocks.length,
      },
    };
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.cssText = 'position:fixed;left:-9999px;top:0;';
      document.body.appendChild(textarea);
      textarea.select();
      try { document.execCommand('copy'); resolve(); } catch (error) { reject(error); }
      document.body.removeChild(textarea);
    });
  }
  function copyDecisions() {
    copyText(JSON.stringify(buildPayload(), null, 2)).then(function () {
      toast('已复制校对结果。');
    }, function () { toast('复制失败，请直接把决定发回对话。'); });
  }
  function submit() {
    var payload = buildPayload();
    if (!review) {
      copyText(JSON.stringify(payload, null, 2)).then(function () {
        setNotice('当前处于离线模式，已复制校对结果，请粘回对话。');
        toast('已复制校对结果。');
      }, function () { toast('复制失败，请直接把决定发回对话。'); });
      return;
    }
    var button = $('submitBtn');
    clearTimeout(draftTimer);
    state.dirty = false;
    button.disabled = true;
    button.textContent = '提交中…';
    review.write(payload).then(function () {
      return review.wake({ unit: 'decisions' });
    }).then(function (wake) {
      state.submitted = true;
      button.disabled = false;
      button.textContent = '再次提交';
      updateSaveState('submitted');
      if (wake && wake.ok === false) {
        toast('已保存校对结果，请回到对话说一声「已完成」。');
      } else {
        toast('已提交校对结果。');
      }
    }).catch(function (error) {
      button.disabled = false;
      button.textContent = '完成校对';
      updateSaveState('error');
      toast('提交失败：' + (error && error.message ? error.message : error));
    });
  }

  /* ------------------------------------------------------------- 抽屉 / 桥梁 */

  function openRail() {
    document.body.classList.add('rail-open');
    $('railScrim').hidden = false;
  }
  function closeRail() {
    document.body.classList.remove('rail-open');
    $('railScrim').hidden = true;
  }
  function bootBridge() {
    if (!window.ReviewBridge) {
      if (!state.restored) updateSaveState('offline');
      showCopyFallback(true);
      return;
    }
    updateSaveState('connecting');
    var timer = setTimeout(function () { if (!review) updateSaveState('offline'); }, 6000);
    window.ReviewBridge.connect().then(function (handle) {
      clearTimeout(timer);
      review = handle;
      updateSaveState('connected');
      restoreHostDraft();
    }, function () {
      clearTimeout(timer);
      updateSaveState('offline');
    });
  }

  /* ------------------------------------------------------------- 事件 */

  function bindEvents() {
    $('undoBtn').addEventListener('click', undo);
    $('listBtn').addEventListener('click', function () {
      if (document.body.classList.contains('rail-open')) closeRail(); else openRail();
    });
    $('railScrim').addEventListener('click', closeRail);
    $('reloadBtn').addEventListener('click', function () {
      if (state.dirty) persistDraft();
      location.reload();
    });
    if ($('copyBtn')) $('copyBtn').addEventListener('click', copyDecisions);
    $('submitBtn').addEventListener('click', submit);

    $('railFilters').addEventListener('click', function (event) {
      var button = event.target.closest('[data-filter]');
      if (!button) return;
      state.filter = button.dataset.filter;
      var buttons = $('railFilters').querySelectorAll('[data-filter]');
      for (var i = 0; i < buttons.length; i += 1) buttons[i].classList.toggle('active', buttons[i] === button);
      renderRail();
    });
    $('railList').addEventListener('click', function (event) {
      var row = event.target.closest('[data-rail-id]');
      if (row) focusItem(row.dataset.railId);
    });

    docNode().addEventListener('mouseover', function (event) {
      var token = event.target.closest('.ai-del,.ai-ins,.ai-check');
      if (token && token !== activePopoverTarget) showPopover(token);
    });
    docNode().addEventListener('mouseout', function (event) {
      var token = event.target.closest('.ai-del,.ai-ins,.ai-check');
      if (!token) return;
      var to = event.relatedTarget && event.relatedTarget.closest ? event.relatedTarget.closest('.ai-del,.ai-ins,.ai-check') : null;
      if (to !== token) hidePopover();
    });
    docNode().addEventListener('focusin', function (event) {
      var token = event.target.closest('.ai-del,.ai-ins,.ai-check');
      if (token) showPopover(token);
    });
    docNode().addEventListener('focusout', function (event) {
      var token = event.target.closest('.ai-del,.ai-ins,.ai-check');
      if (token) hidePopover();
    });
    $('workspace').addEventListener('scroll', function () {
      if (activePopoverTarget && activePopoverTarget.matches && activePopoverTarget.matches(':hover')) {
        showPopover(activePopoverTarget);
      } else {
        hidePopover();
      }
    });
    docNode().addEventListener('error', function (event) {
      if (event.target && event.target.tagName === 'IMG') event.target.classList.add('broken');
    }, true);

    docNode().addEventListener('click', function (event) {
      var check = event.target.closest('.ai-check');
      if (check) {
        event.preventDefault();
        toggleCheck(check.dataset.aiId);
        return;
      }
      var token = event.target.closest('.ai-del,.ai-ins');
      if (token) {
        event.preventDefault();
        var mode = token.classList.contains('ai-ins') ? 'apply' : 'reject';
        applyItem(token.dataset.aiId, mode);
      }
    });
    docNode().addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      var active = document.activeElement;
      if (!active || !active.matches || !active.matches('.ai-del,.ai-ins,.ai-check')) return;
      event.preventDefault();
      if (active.classList.contains('ai-check')) toggleCheck(active.dataset.aiId);
      else {
        var mode = active.classList.contains('ai-ins') ? 'apply' : 'reject';
        applyItem(active.dataset.aiId, mode);
      }
    });
    docNode().addEventListener('input', function () {
      markManualBlock();
      markDirty();
      scheduleStatus();
    });
    docNode().addEventListener('focus', function () {
      try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (error) { /* ignore */ }
    });
    docNode().addEventListener('paste', function (event) {
      if (!event.clipboardData) return;
      event.preventDefault();
      var text = event.clipboardData.getData('text/plain');
      try {
        document.execCommand('insertText', false, text);
      } catch (error) {
        var selection = window.getSelection();
        if (!selection || !selection.rangeCount) return;
        var range = selection.getRangeAt(0);
        range.deleteContents();
        range.insertNode(document.createTextNode(text));
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    });
    docNode().addEventListener('mousedown', function () {
      if (state.activeItem) {
        setTimeout(function () {
          if (!window.getSelection().toString()) {
            state.activeItem = null;
            renderRail();
          }
        }, 0);
      }
    });

    document.addEventListener('keydown', function (event) {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'z'
        && state.undoStack.length) {
        event.preventDefault();
        undo();
        return;
      }
      if (event.key === 'Escape') {
        hidePopover();
        if (document.body.classList.contains('rail-open')) closeRail();
      }
    });

    window.addEventListener('beforeunload', function (event) {
      if (!state.dirty) return;
      event.preventDefault();
      event.returnValue = '';
    });

    var media = window.matchMedia('(prefers-color-scheme: dark)');
    function applyTheme() { document.body.toggleAttribute('data-ds-dark-theme', media.matches); }
    applyTheme();
    if (media.addEventListener) media.addEventListener('change', applyTheme);
  }

  /* ------------------------------------------------------------- 启动 */

  function boot() {
    renderHead();
    renderDoc();
    var restored = restoreLocalDraft();
    bindEvents();
    updateStatusNow();
    updateUndoButton();
    if (restored) {
      updateSaveState('restored');
      setNotice('已恢复上次未提交的草稿。');
    }
    bootBridge();
    if (!restored && !window.ReviewBridge) updateSaveState('offline');
    state.submitted = false;
  }

  boot();
  window.__PROOFREAD_APP__ = {
    state: state,
    payload: buildPayload,
    finalText: function () { return buildPayload().final_text; },
    reset: function () {
      hidePopover();
      docNode().innerHTML = BLOCKS.map(blockHtml).join('');
      state.manualBlocks.clear();
      state.resolutions = {};
      state.undoStack = [];
      updateUndoButton();
      updateStatusNow();
    },
  };
}());
