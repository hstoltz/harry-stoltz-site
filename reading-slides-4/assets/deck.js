/* Reading course deck runtime: maths, builds, statement pop-ups.
   Arrow keys (or a presenter remote) move one build at a time, in both directions.
   Clicking or tapping a slide does nothing; clicking a reference opens it in place. */
(() => {
  const katexOptions = {
    delimiters: [
      {left: '\\[', right: '\\]', display: true},
      {left: '\\(', right: '\\)', display: false},
    ],
    macros: {
      '\\ket': '\\lvert #1\\rangle',
      '\\bra': '\\langle #1\\rvert',
      '\\Stab': '\\operatorname{Stab}',
      '\\vP': '\\vec{P}',
      '\\vQ': '\\vec{Q}',
      '\\C': '\\mathbb{C}',
      '\\rl': '{\\color{#0000b3}(\\boldsymbol{#1})}',
    },
    throwOnError: true,
    strict: 'ignore',
  };
  renderMathInElement(document.body, katexOptions);
  for (const template of document.querySelectorAll('template')) renderMathInElement(template.content, katexOptions);

  /* Safari can break a line between inline maths and the punctuation touching it,
     leaving a full stop at the start of a line. Keep maths and whatever touches it together. */
  const mathBox = el => el.nodeType === 1 && (el.classList.contains('katex')
    || (el.tagName === 'SPAN' && el.childNodes.length === 1 && el.firstChild.nodeType === 1 && el.firstChild.classList.contains('katex')));
  const glue = root => {
    for (const k of [...root.querySelectorAll('.katex')]) {
      if (k.closest('.katex-display, .glued')) continue;
      /* auto-render puts each formula in a bare span of its own; the text touching it is that span's sibling */
      const first = k.parentElement && k.parentElement.tagName === 'SPAN' && mathBox(k.parentElement) ? k.parentElement : k;
      const prev = first.previousSibling;
      const lead = prev && prev.nodeType === 3 ? (prev.data.match(/\S+$/) || [''])[0] : '';
      const span = document.createElement('span');
      span.className = 'nw glued';
      first.before(span);
      if (lead) { prev.data = prev.data.slice(0, prev.data.length - lead.length); span.append(lead); }
      span.append(first);
      for (;;) {
        const next = span.nextSibling;
        if (!next || next.nodeType !== 3) break;
        const run = (next.data.match(/^\S+/) || [''])[0];
        if (!run) break;
        span.append(run);
        next.data = next.data.slice(run.length);
        if (next.data.length) break;
        const after = next.nextSibling;
        next.remove();
        if (after && mathBox(after)) span.append(after); else break;
      }
      if (span.childNodes.length === 1) span.replaceWith(first);
    }
  };
  glue(document.body);
  for (const template of document.querySelectorAll('template')) glue(template.content);

  /* ---- builds ---- */
  const parseSet = text => {
    const ranges = text.split(/[\s,]+/).filter(Boolean).map(part => {
      const m = part.match(/^(\d+)(-(\d*))?$/);
      if (!m) throw new Error('bad data-on: ' + text);
      const lo = Number(m[1]);
      const hi = m[2] ? (m[3] === '' ? Infinity : Number(m[3])) : lo;
      return [lo, hi];
    });
    return n => ranges.some(([lo, hi]) => n >= lo && n <= hi);
  };
  const parsePos = text => text.split(';').map(s => s.trim()).filter(Boolean).map(entry => {
    const [k, v] = entry.split(':');
    const [x, y] = v.split(',').map(Number);
    return [Number(k), x, y || 0];
  }).sort((a, b) => a[0] - b[0]);

  const decks = new Map();
  for (const slide of document.querySelectorAll('.reveal .slides > section')) {
    const pieces = [...slide.querySelectorAll('[data-on]')].map(el => ({el, test: parseSet(el.dataset.on)}));
    const movers = [...slide.querySelectorAll('[data-pos]')].map(el => ({el, keys: parsePos(el.dataset.pos)}));
    const marks = [...slide.querySelectorAll('[data-cur]')].map(el => ({el, test: parseSet(el.dataset.cur)}));
    const count = Number(slide.dataset.builds || 0);
    for (let i = 0; i < count; i++) {
      const step = document.createElement('span');
      step.className = 'fragment build-step';
      step.dataset.fragmentIndex = String(i);
      step.setAttribute('aria-hidden', 'true');
      slide.append(step);
    }
    decks.set(slide, {pieces, movers, marks, count, shown: -1});
  }

  function show(slide, instant) {
    const deck = decks.get(slide);
    if (!deck) return;
    const build = slide.querySelectorAll('.build-step.visible').length;
    if (build === deck.shown && !instant) return;
    deck.shown = build;
    slide.dataset.build = String(build);
    if (instant) slide.classList.add('no-anim');
    for (const {el, test} of deck.pieces) {
      const on = test(build);
      el.classList.toggle('on', on);
      el.setAttribute('aria-hidden', String(!on));
    }
    for (const {el, test} of deck.marks) el.classList.toggle('cur', test(build));
    for (const {el, keys} of deck.movers) {
      let x = 0, y = 0;
      for (const [k, kx, ky] of keys) if (build >= k) { x = kx; y = ky; }
      el.style.transform = `translate(${x}px, ${y}px)`;
    }
    if (instant) { void slide.offsetWidth; slide.classList.remove('no-anim'); }
  }
  const showAll = instant => { for (const slide of decks.keys()) show(slide, instant); };

  Reveal.initialize({
    width: 960,
    height: 700,
    margin: .08,
    center: false,
    controls: false,
    touch: false,
    mouseWheel: false,
    progress: true,
    slideNumber: 'c/t',
    hash: true,
    transition: 'none',
    navigationMode: 'linear',
    scrollActivationWidth: null,
    plugins: [RevealNotes],
  }).then(() => {
    showAll(true);
    Reveal.on('slidechanged', () => { closePopup(); showAll(true); });
    Reveal.on('fragmentshown', event => show(event.fragment.closest('section')));
    Reveal.on('fragmenthidden', event => show(event.fragment.closest('section')));
  });

  /* ---- statement pop-ups ---- */
  const host = document.querySelector('.reveal');
  const dialog = document.createElement('dialog');
  dialog.className = 'popup';
  dialog.innerHTML = '<button type="button" class="popup-close" aria-label="Close">×</button><div class="popup-body"></div>';
  host.append(dialog);
  const body = dialog.querySelector('.popup-body');
  let opener = null;

  function closePopup() {
    if (!dialog.open) return;
    dialog.close();
    if (opener) opener.focus({preventScroll: true});
  }
  function openPopup(link) {
    const id = link.dataset.ref;
    const template = document.getElementById('ref-' + id);
    const source = template ? template.content : document.querySelector(`[data-stmt="${id}"]`);
    if (!source) return;
    const clones = [];
    const children = template ? [...source.children] : [source];
    for (const child of children) {
      const clone = child.cloneNode(true);
      clone.removeAttribute('id');
      clone.removeAttribute('data-on');
      clone.removeAttribute('data-stmt');
      clone.classList.remove('on');
      clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
      clone.querySelectorAll('[data-on]').forEach(el => { if (el.hasAttribute('data-popup-skip')) el.remove(); else { el.removeAttribute('data-on'); el.classList.remove('on'); } });
      clone.querySelectorAll('[data-popup-skip]').forEach(el => el.remove());
      clone.querySelectorAll('a.ref, a.rule').forEach(a => { const span = document.createElement('span'); span.innerHTML = a.innerHTML; a.replaceWith(span); });
      clones.push(clone);
    }
    body.replaceChildren(...clones);
    opener = link;
    dialog.showModal();
    dialog.querySelector('button').focus({preventScroll: true});
  }
  document.addEventListener('click', event => {
    const link = event.target.closest('a[data-ref]');
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    openPopup(link);
  }, true);
  dialog.querySelector('button').addEventListener('click', closePopup);
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) closePopup();
  });
  dialog.addEventListener('cancel', event => { event.preventDefault(); closePopup(); });
  document.addEventListener('keydown', event => {
    if (!dialog.open) return;
    event.stopImmediatePropagation();
    if (event.key === 'Escape') { event.preventDefault(); closePopup(); }
  }, true);
  window.addEventListener('beforeprint', closePopup);
})();
