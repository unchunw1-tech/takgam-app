// 화면·상태
(function (g) {
  const C = g.Calc, A = g.Api;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'takgam.v1', CFG = 'takgam.cfg';
  const DEF_F = { ext: 1, int: 1, floor: 1, pos: 1, svc: 1, size: 1, etc: 1 };

  const today = () => C.fmtDate(new Date(), '-');
  const blank = () => ({ addr: '', dong: '', ho: '', base: today(), bld: null, cases: null, pick: [], yrs: 1, pct: 10, calc: [], rate: '1.0', extra: '0', region: '', sise: '', manual: [] });
  let S;
  try { S = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (_) { S = blank(); }
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));

  const App = {
    settings() {
      let c = {};
      try { c = JSON.parse(localStorage.getItem(CFG) || '{}'); } catch (_) {}
      if (!c.proxy && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) c.proxy = 'http://127.0.0.1:8787';
      return c;
    },
  };
  g.App = App;

  // ---------- 탭 ----------
  let cur = 't1';
  function show(t) {
    cur = t;
    document.querySelectorAll('main section').forEach((s) => s.classList.toggle('on', s.id === t));
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    $('sticky').hidden = t !== 't4';
    if (t === 't3') renderCalc();
    if (t === 't4') renderSheet();
    if (t === 'tS') { $('logView').textContent = A.log.slice(-40).map((l) => `[${l.t}] ${l.label} (${l.status})\n${l.body}`).join('\n\n') || '(기록 없음)'; }
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => show(b.dataset.t)));
  $('btnSettings').onclick = () => show('tS');
  $('btnBack').onclick = () => show('t1');

  // ---------- 입력 바인딩 ----------
  for (const id of ['addr', 'dong', 'ho', 'base', 'rate', 'extra', 'region', 'sise']) {
    const el = $(id);
    el.value = S[id] ?? '';
    el.addEventListener('input', () => { S[id] = el.value; save(); if (cur === 't4') renderSheet(); });
  }
  function chips(boxId, key, after) {
    const box = $(boxId);
    const paint = () => box.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', String(S[key]) === c.dataset.v));
    box.querySelectorAll('.chip').forEach((c) => (c.onclick = () => { S[key] = key === 'rate' ? c.dataset.v : +c.dataset.v; save(); paint(); after && after(); }));
    paint();
    return paint;
  }
  chips('chipYrs', 'yrs');
  chips('chipPct', 'pct');
  const paintRate = chips('chipRate', 'rate', () => { $('rate').value = S.rate; renderSheet(); });
  $('rate').addEventListener('input', paintRate);

  // ---------- 네이버지도 열기 ----------
  // 대장 조회로 찾은 전체 지번주소가 있으면 그걸, 없으면 입력한 지번을 검색어로 쓴다.
  $('btnMap').onclick = () => {
    const typed = S.addr.trim();
    const full = S.bld && S.bld.addrFull ? String(S.bld.addrFull).trim() : '';
    const q = full || typed;
    if (!q) { $('errBld').textContent = '지번주소를 먼저 입력하세요.'; $('addr').focus(); return; }
    $('errBld').textContent = '';
    window.open('https://map.naver.com/p/search/' + encodeURIComponent(q), '_blank', 'noopener');
  };

  // ---------- ① 대장 ----------
  function renderBld() {
    const b = S.bld;
    $('bldCard').hidden = $('unitCard').hidden = !b;
    if (!b) return;
    const kv = [['찾은 필지', b.matched], ['소재지', b.addrFull + (b.road ? '\n[도로명] ' + b.road : '')], ['건물명', b.bldName], ['사용승인일', b.approval],
      ['구조', b.struct], ['주용도', b.purpose], ['전체층수', b.floors], ['세대수', b.households]];
    $('bldKv').innerHTML = kv.map(([k, v]) => `<div>${esc(k)}</div><div style="white-space:pre-wrap">${esc(v)}</div>`).join('');
    $('unitList').innerHTML = b.units.map((u, i) => `
      <div class="unit"><b>${'가나다라마바사아자차카타파하'[i] || i + 1}. ${esc(u.label)}</b>
        <div class="kv" style="margin-top:4px">
          <div>전유면적</div><div class="num">${C.area(u.excl)} ㎡</div>
          <div>공용면적</div><div class="num">${C.area(u.common)} ㎡ <span class="muted">(기타공용 ${C.area(u.etcCommon)})</span></div>
          <div>공급면적</div><div class="num">${C.area(C.round(u.excl + u.common, 4))} ㎡</div>
          <div>공동주택가격</div><div class="num">${u.price ? C.won(u.price) + ' 원' : '<span class="muted">없음</span>'}</div>
        </div></div>`).join('');
  }
  $('btnBld').onclick = async () => {
    const btn = $('btnBld');
    btn.disabled = true; $('errBld').textContent = '';
    try {
      const b = await A.fetchBuilding(S.addr.trim(), S.dong.trim(), S.ho.trim(), (m) => ($('progBld').textContent = m + '…'));
      S.bld = b;
      S.calc = b.units.map((_, i) => S.calc[i] || { caseNo: 1, adj: 1, f: { ...DEF_F } });
      save(); renderBld();
      $('progBld').textContent = '완료: ' + b.units.length + '개 호';
    } catch (e) {
      $('progBld').textContent = ''; $('errBld').textContent = '오류: ' + e.message;
    } finally { btn.disabled = false; }
  };

  // ---------- ② 사례 ----------
  const allCases = () => [...((S.cases && S.cases.list) || []), ...S.manual].map((c, i) => ({ ...c, i }));
  const numbered = () => { const L = allCases(); return S.pick.filter((i) => L[i]).map((i) => L[i]); };   // 기호 1~5
  // 등기일자 표시 (직접 넣은 사례·예전에 저장된 사례는 정보가 없어 표시하지 않음)
  const rgstTag = (c) => c.rgst === undefined || c.manual ? ''
    : c.rgst ? ` <span class="muted" style="font-size:12.5px">· 등기 ${esc(c.rgst)}</span>`
    : ' <span class="rgstNo">미등기</span>';
  function renderCases() {
    const L = allCases();
    $('caseCard').hidden = !L.length;
    const sm = S.cases && S.cases.summary;
    $('caseSummary').textContent = sm ? (sm.kind ? `[${sm.kind}] ` : '') + `기간 ${sm.start} ~ ${sm.base} (${sm.yrs}년), 면적 ±${sm.pct}% · ${S.cases.list.length}건` +
      (sm.baseIdx ? ` · ${sm.idxName || '지수'} ${S.cases.regionLabel}, 기준시점 적용 ${sm.baseIdx}` : '') : '';
    $('errCases').textContent = S.cases && S.cases.idxErr ? '시점수정치를 1.00000으로 두었습니다: ' + S.cases.idxErr : '';
    $('caseList').innerHTML = L.map((c) => {
      const k = S.pick.indexOf(c.i);
      return `<div class="case ${k >= 0 ? 'sel' : ''}" data-i="${c.i}">
        <div class="no ${k >= 0 ? '' : 'off'}">${k >= 0 ? k + 1 : '·'}</div>
        <div>${esc(c.date)} · ${esc(c.name)}${rgstTag(c)}<br><span class="muted">${C.area(c.area)}㎡ · ${C.won(c.amt / 10000)}만원 · ${C.won(c.unit)}원/㎡ ×
          <input class="fIn" data-i="${c.i}" value="${c.f.toFixed(5)}" inputmode="decimal" style="width:84px;padding:2px 4px;font-size:13px"></span></div>
        <div class="r"><span class="big">${C.won(c.adj)}</span><br><span class="muted">원/㎡</span></div>
        ${c.note ? `<details style="grid-column:2/4"><summary>시점수정 근거</summary><pre>${esc(c.note)}</pre></details>` : ''}
        ${c.manual ? `<div style="grid-column:2/4"><button class="chip delM" data-i="${c.i}">삭제</button></div>` : ''}
      </div>`;
    }).join('');
    $('caseList').querySelectorAll('.case').forEach((el) => (el.onclick = (ev) => {
      if (ev.target.closest('input,details,button')) return;
      const i = +el.dataset.i, k = S.pick.indexOf(i);
      if (k >= 0) S.pick.splice(k, 1);
      else if (S.pick.length < 5) { S.pick.push(i); S.pick.sort((a, b) => allCases()[a].adj - allCases()[b].adj); }
      else return alert('기호는 5개까지입니다. 다른 사례를 먼저 해제하세요.');
      save(); renderCases();
    }));
    $('caseList').querySelectorAll('.fIn').forEach((el) => el.addEventListener('change', () => {
      const i = +el.dataset.i, v = parseFloat(el.value);
      if (!(v > 0)) return;
      const n = (S.cases ? S.cases.list.length : 0);
      const c = i < n ? S.cases.list[i] : S.manual[i - n];
      c.f = v; c.adj = C.round(c.unit * v, 0); c.note = c.note ? c.note + '\n(시점수정치를 ' + v.toFixed(5) + '로 직접 고침)' : '';
      save(); renderCases();
    }));
    $('caseList').querySelectorAll('.delM').forEach((el) => (el.onclick = () => {
      const i = +el.dataset.i, n = S.cases ? S.cases.list.length : 0;
      S.manual.splice(i - n, 1);
      S.pick = S.pick.filter((p) => p !== i).map((p) => (p > i ? p - 1 : p));
      save(); renderCases();
    }));
  }
  $('btnCases').onclick = async () => {
    if (!S.bld) return ($('errCases').textContent = '① 대상에서 대장 자동입력을 먼저 하세요.');
    const base = C.parseDate(S.base);
    if (!base) return ($('errCases').textContent = '기준시점을 입력하세요.');
    const btn = $('btnCases');
    btn.disabled = true; $('errCases').textContent = '';
    try {
      const r = await A.fetchCases(S.bld, base, S.bld.units[0].excl, S.yrs, S.pct, (m) => ($('progCases').textContent = m + '…'));
      S.cases = r;
      S.pick = r.list.slice(0, 5).map((_, i) => i);
      save(); renderCases();
      $('progCases').textContent = r.list.length ? '완료: ' + r.list.length + '건' : '조건에 맞는 실거래가 없습니다. 기간이나 면적 범위를 넓혀 보세요.';
    } catch (e) {
      $('progCases').textContent = ''; $('errCases').textContent = '오류: ' + e.message;
    } finally { btn.disabled = false; }
  };
  $('btnAddCase').onclick = () => {
    const d = C.parseDate($('mDate').value), a = parseFloat($('mArea').value), amt = parseFloat(($('mAmt').value || '').replace(/,/g, '')) * 10000, f = parseFloat($('mF').value) || 1;
    if (!d || !(a > 0) || !(amt > 0)) return alert('거래일, 전용면적, 거래금액을 넣어 주세요.');
    const unit = C.round(amt / a, 0);
    S.manual.push({ date: C.fmtDate(d, '-'), name: $('mName').value.trim() || '직접 입력', area: a, amt, unit, f, adj: C.round(unit * f, 0), note: '', manual: true });
    const idx = allCases().length - 1;
    if (S.pick.length < 5) S.pick.push(idx);
    save(); renderCases();
    ['mDate', 'mArea', 'mAmt', 'mName'].forEach((id) => ($(id).value = ''));
  };

  // ---------- ③ 산출 ----------
  function unitResult(i) {
    const N = numbered(), c = S.calc[i], u = S.bld.units[i];
    const cs = N[(c.caseNo || 1) - 1];
    if (!cs) return null;
    const price = C.unitPrice(cs, +c.adj || 1, c.f);
    return { cs, price, calcV: price * u.excl, value: C.value(price, u.excl) };
  }
  function renderCalc() {
    const ok = S.bld && numbered().length;
    $('calcEmpty').hidden = !!ok;
    if (!ok) { $('calcList').innerHTML = ''; return; }
    const N = numbered();
    const F = [['ext', '외부요인'], ['int', '내부요인'], ['floor', '층별 효용'], ['pos', '위치별 효용'], ['svc', '서비스면적'], ['size', '면적의 대소'], ['etc', '기타요인']];
    $('calcList').innerHTML = S.bld.units.map((u, i) => {
      const c = S.calc[i];
      return `<div class="card" data-u="${i}">
        <h2>${'가나다라마바사아자차카타파하'[i] || i + 1}. ${esc(u.label)} <span class="muted">전유 ${C.area(u.excl)}㎡</span></h2>
        <div class="row">
          <div><label>비교 사례 기호</label><select class="cNo">${N.map((x, k) => `<option value="${k + 1}" ${c.caseNo === k + 1 ? 'selected' : ''}>${k + 1}. ${esc(x.date)} ${esc(x.name)}</option>`).join('')}</select></div>
          <div style="flex:0 0 90px"><label>사정보정</label><input class="cAdj" value="${c.adj}" inputmode="decimal"></div>
        </div>
        <div class="fac">${F.map(([k, nm]) => `<div><label>${nm}</label><input class="cF" data-k="${k}" value="${c.f[k]}" inputmode="decimal"></div>`).join('')}</div>
        <div class="out"></div>
      </div>`;
    }).join('');
    $('calcList').querySelectorAll('.card').forEach((card) => {
      const i = +card.dataset.u, c = S.calc[i];
      const paint = () => {
        const r = unitResult(i);
        card.querySelector('.out').innerHTML = !r ? '<div class="err">사례 기호를 고르세요.</div>' : `
          <div class="res"><span>호별요인 ${C.hoFactor(c.f).toFixed(2)} · 요인 누계 ${C.totFactor(c.f).toFixed(3)}</span></div>
          <div class="muted">${esc(C.factorNote(c.f))}</div>
          <div class="res"><span>${C.won(r.cs.unit)} × ${(+c.adj).toFixed(3)} × ${r.cs.f.toFixed(5)} × ${C.totFactor(c.f).toFixed(3)}</span></div>
          <div class="res"><span>산정단가</span><b class="num">${C.won(r.price)} 원/㎡</b></div>
          <div class="res"><span>시산가액</span><span class="num">${C.won(Math.floor(r.calcV))} 원</span></div>
          <div class="res"><span>결정가액 (천만원 미만 절사)</span><b class="num">${C.won(r.value)} 원</b></div>`;
      };
      card.querySelector('.cNo').onchange = (e) => { c.caseNo = +e.target.value; save(); paint(); };
      card.querySelector('.cAdj').oninput = (e) => { const v = parseFloat(e.target.value); if (v > 0) { c.adj = v; save(); paint(); } };
      card.querySelectorAll('.cF').forEach((el) => (el.oninput = () => { const v = parseFloat(el.value); if (v > 0) { c.f[el.dataset.k] = v; save(); paint(); } }));
      paint();
    });
  }

  // ---------- ④ 견적 ----------
  $('regionList').innerHTML = (g.TRAVEL || []).map((x) => `<option value="${esc(x[1])}">${esc(x[0] || '')}</option>`).join('');
  function estData() {
    const b = S.bld;
    if (!b) return null;
    const rows = b.units.map((u, i) => {
      const r = S.calc[i] ? unitResult(i) : null;
      const k = u.label.indexOf(' 제');
      const dongHo = ((b.dongNm || '') + ' ' + (k >= 0 ? u.label.slice(k + 2) : u.label)).trim();
      return { jibun: b.estJibun, name: b.complex, dongHo, excl: u.excl, price: r ? r.price : null, value: r ? r.value : null };
    });
    const sum = rows.reduce((s, r) => s + (r.value || 0), 0);
    const n = rows.length;
    const loc = (b.estJibun + (b.estRoad ? '(' + b.estRoad + ')' : '') + ' ' + b.complex + ' ' + (rows[0] ? rows[0].dongHo : '')).replace(/\s+/g, ' ').trim() + (n > 1 ? ' 외 ' + (n - 1) + '개호' : '');
    const rate = parseFloat(S.rate) || 1;
    const hit = C.findTravel(S.region);
    const travel = hit.length === 1 ? hit[0][2] : null;
    const extra = parseFloat(String(S.extra).replace(/,/g, '')) || 0;
    const fee = C.fee(sum, rate);
    const tr = (travel || 0) + extra;
    return { rows, sum, loc, rate, hit, travel, extra, fee, tr, total: C.total(fee, tr) };
  }
  function renderSheet() {
    const d = estData();
    const hitEl = $('regionHit');
    if (!d) { $('sheet').innerHTML = '<div class="muted">① 대상부터 진행하세요.</div>'; return; }
    hitEl.textContent = !S.region ? '' : d.hit.length === 1 ? `${d.hit[0][0] || ''} ${d.hit[0][1]} · 총 여비 ${C.won(d.hit[0][2])}원` :
      d.hit.length ? '후보가 여러 개입니다: ' + d.hit.slice(0, 6).map((x) => x[0] + ' ' + x[1]).join(', ') + ' → 도 이름까지 넣어 주세요.' : '출장비 표에서 찾지 못했습니다.';
    const base = C.parseDate(S.base);
    const cfg = App.settings();
    const first = d.rows[0];
    $('sheet').innerHTML = `
      <h3>예상 감정평가액</h3>
      <table><tr><th style="width:70px">소재지</th><td class="l">${esc(d.loc)}</td></tr>
      <tr><th>기준시점</th><td class="l">${base ? C.fmtDate(base) : ''}</td></tr></table>
      <div class="cap">[예상 감정평가액]</div>
      <table><tr><th>구분</th><th>소재지 및 지번</th><th>건물명</th><th>동,호수</th><th>전유면적(㎡)</th><th>단가(원/㎡)</th><th>평가액(원)</th></tr>
      ${d.rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.jibun)}</td><td>${esc(r.name)}</td><td>${esc(r.dongHo)}</td><td class="r">${C.area(r.excl)}</td><td class="r">${C.won(r.price)}</td><td class="r">${C.won(r.value)}</td></tr>`).join('')}
      <tr><th colspan="6">합 계</th><td class="r"><b>${C.won(d.sum)}</b></td></tr></table>
      <div class="cap">[추정시가]</div>
      <table><tr><th>구분</th><th>동,호수</th><th>전유면적(㎡)</th><th>추정시가(원)</th></tr>
      <tr><td>구분건물</td><td>${esc(first ? first.dongHo + (d.rows.length > 1 ? ' 외 ' + (d.rows.length - 1) + '개호' : '') : '')}</td>
      <td class="r">${C.area(C.round(d.rows.reduce((s, r) => s + r.excl, 0), 4))}</td><td>${esc(S.sise)}</td></tr></table>
      <div class="cap">[예상수수료]</div>
      <table><tr><th>평가수수료(원)</th><th>여비 및 기타실비(원)</th><th>총액(원)(부가세포함)</th></tr>
      <tr><td class="r">${C.won(d.fee)}</td><td class="r">${d.travel === null && !d.extra ? '<span style="color:#b3261e">지역 확인</span>' : C.won(d.tr)}</td><td class="r"><b>${C.won(d.total)}</b></td></tr></table>
      ${cfg.office ? `<div class="foot">${esc(cfg.office)}</div>` : ''}`;
    fitSheet();
  }
  function fitSheet() {
    const w = $('sheetWrap'), s = $('sheet');
    if (!w.clientWidth) return;
    const k = Math.min(1, w.clientWidth / s.offsetWidth);
    s.style.transform = 'scale(' + k + ')';
    w.style.height = s.offsetHeight * k + 'px';
  }
  window.addEventListener('resize', fitSheet);
  async function sheetBlob() {
    if (!g.html2canvas) {
      await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js'; s.onload = res; s.onerror = () => rej(new Error('이미지 도구를 불러오지 못했습니다(인터넷 연결 확인).')); document.head.appendChild(s); });
    }
    const s = $('sheet');
    s.classList.add('cap-mode');
    try {
      const cv = await g.html2canvas(s, { scale: 2.5, backgroundColor: '#ffffff', windowWidth: 760 });
      return await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.92));
    } finally { s.classList.remove('cap-mode'); }
  }
  const fileName = () => ((S.bld ? S.bld.complex + ' ' + (estData().rows[0] || {}).dongHo : '견적') + '_견적.jpg').replace(/[\\/:*?"<>|]/g, '');
  $('btnSaveImg').onclick = async () => {
    try {
      const blob = await sheetBlob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = fileName(); a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) { alert(e.message); }
  };
  $('btnShare').onclick = async () => {
    try {
      const blob = await sheetBlob();
      const file = new File([blob], fileName(), { type: 'image/jpeg' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: '예상 감정평가액' });
      else $('btnSaveImg').click();
    } catch (e) { if (e.name !== 'AbortError') alert(e.message); }
  };

  // ---------- 설정 ----------
  const cfg0 = App.settings();
  $('sProxy').value = cfg0.proxy || ''; $('sToken').value = cfg0.token || ''; $('sOffice').value = cfg0.office || '';
  $('btnSave').onclick = () => {
    localStorage.setItem(CFG, JSON.stringify({ proxy: $('sProxy').value.trim(), token: $('sToken').value, office: $('sOffice').value.trim() }));
    $('pingMsg').textContent = '저장했습니다.';
  };
  $('btnPing').onclick = async () => {
    $('btnSave').onclick();
    $('pingMsg').textContent = '확인 중…';
    try { await A.ping(); $('pingMsg').textContent = '연결 성공'; } catch (e) { $('pingMsg').textContent = '연결 실패: ' + e.message; }
  };
  $('btnNew').onclick = () => {
    if (!confirm('입력한 대상·사례·산출 내용을 모두 지울까요? (설정은 그대로)')) return;
    const keep = { rate: S.rate, region: S.region };
    S = Object.assign(blank(), keep); save(); location.reload();
  };

  renderBld(); renderCases();
  if (!App.settings().proxy) show('tS');
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})(window);
