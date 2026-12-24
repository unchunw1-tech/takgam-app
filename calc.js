// 계산·문자열 규칙 (탁감견적_구분건물.xlsm 의 수식·VBA 와 같게)
(function (g) {
  const C = {};

  // ---------- 숫자 ----------
  C.round = (v, d = 0) => { const m = 10 ** d; return Math.round((v + Math.sign(v) * 1e-9) * m) / m; };   // 엑셀 ROUND(사사오입)
  C.rounddown = (v, d) => { const m = 10 ** -d; return Math.floor(v / m + 1e-9) * m; };                 // ROUNDDOWN(v, -d)
  C.won = (v) => (v === null || v === undefined || v === '' || isNaN(v) ? '' : Math.round(v).toLocaleString('ko-KR'));
  C.area = (v) => (v === null || v === undefined || v === '' || isNaN(v) ? '' : (+v).toLocaleString('ko-KR', { maximumFractionDigits: 4 }));

  // ---------- 수수료 (수수료계산.xlsx '수수료 계산'!C2) ----------
  const BANDS = [[5e7, 4.5e8, 11], [5e8, 5e8, 9], [1e9, 4e9, 8], [5e9, 5e9, 7], [1e10, 4e10, 6], [5e10, 5e10, 5],
    [1e11, 2e11, 4], [3e11, 3e11, 3], [6e11, 4e11, 2], [1e12, null, 1]];
  C.fee = (amount, rate) => {
    let s = 0;
    for (const [start, width, r] of BANDS) if (amount > start) s += (width === null ? amount - start : Math.min(amount - start, width)) * r / 10000;
    return 250000 + rate * s;
  };
  C.total = (fee, travel) => C.rounddown(fee + travel, -3) * 1.1;   // ROUNDDOWN(수수료+여비,-3)*1.1

  // ---------- 여비 ('출장비' 시트 K열) ----------
  const ns = (s) => String(s || '').replace(/\s+/g, '');
  C.findTravel = (q) => {
    const T = g.TRAVEL || [];
    q = ns(q);
    if (!q) return [];
    let hit = T.filter((x) => ns(x[1]) === q);
    if (!hit.length) hit = T.filter((x) => q.endsWith(ns(x[1])) && q.includes(x[0].slice(0, 2)));
    if (!hit.length) hit = T.filter((x) => ns(x[1]).includes(q) || q.includes(ns(x[1])));
    return hit;
  };

  // ---------- 가치형성요인 ----------
  C.hoFactor = (f) => C.round(f.floor * f.pos * f.svc * f.size, 2);                        // S47 = ROUND(PRODUCT(O:R),2)
  C.totFactor = (f) => C.round(f.ext * f.int * C.hoFactor(f) * f.etc, 3);                   // G47 = ROUND(PRODUCT(C:F),3)
  C.unitPrice = (c, adj, f) => C.round(c.unit * adj * c.f * C.totFactor(f), 0);            // H109 = ROUND(사례단가*사정*시점*요인,0)
  C.value = (price, excl) => C.rounddown(price * excl, -7);                                // F140 = ROUNDDOWN(단가*전유,-7)
  C.factorNote = (f) => {                                                                   // C48 문구
    const t = C.totFactor(f);
    if (t === 1) return '개별요인 유사함.';
    let s = '';
    const one = (v, name) => { if (v > 1) s += name + ' 우세 '; else if (v < 1) s += name + ' 열세 '; };
    one(f.ext, '외부요인(고객 유동성, 인근 부동산의 이용상황 등)');
    one(f.int, '내부요인(노후도, 주차시설의 편의성 등)');
    one(C.hoFactor(f), '호별요인(층별, 위치별 효용 등)');
    one(f.etc, '기타요인( 등)');
    return s + '함.';
  };

  // ---------- 주소·이름 ----------
  const SIDO = [['서울특별시', '서울'], ['부산광역시', '부산'], ['대구광역시', '대구'], ['인천광역시', '인천'], ['광주광역시', '광주'],
    ['대전광역시', '대전'], ['울산광역시', '울산'], ['세종특별자치시', '세종'], ['경기도', '경기'], ['강원특별자치도', '강원'], ['강원도', '강원'],
    ['충청북도', '충북'], ['충청남도', '충남'], ['전북특별자치도', '전북'], ['전라북도', '전북'], ['전라남도', '전남'], ['경상북도', '경북'],
    ['경상남도', '경남'], ['제주특별자치도', '제주']];
  C.shortSido = (s) => { for (const [a, b] of SIDO) if (s.startsWith(a + ' ')) return b + s.slice(a.length); return s; };
  C.roadShort = (s) => { const t = (s || '').split(' '); const i = t.findIndex((w) => /[로길]$/.test(w)); return i < 0 ? s : t.slice(i).join(' '); };
  C.digits = (s) => String(s || '').replace(/\D/g, '');
  C.dongMatch = (api, inp) => {
    inp = String(inp || '').trim();
    if (!inp) return true;
    const b = C.digits(inp);
    if (b) return C.digits(api) === b;
    const z = (x) => String(x).replace(/제/g, '').replace(/동/g, '');
    return z(api) === z(inp);
  };
  C.floorText = (f) => {
    let s = f.startsWith('지하') ? f : f.startsWith('지') ? '지하' + f.slice(1) : '제' + f;
    return s.endsWith('층') ? s : s + '층';
  };
  C.splitHo = (s) => String(s || '').replace(/，|\/|\s/g, ',').split(',').map((p) => p.replace(/호|제/g, '').trim()).filter(Boolean);
  C.isEtcCommon = (nm) => ['주차', '관리사무', '경비', '기계', '전기실', '발전', '펌프', '통신', '휀룸', '팬룸', '폐기물', '주민', '경로', '보육',
    '어린이', '커뮤니티', '휘트니스', '도서', 'MDF', '방재', '열교환', '저수조'].some((k) => nm.includes(k));
  C.aptName = (s) => { s = (s || '').trim(); const m = s.match(/^(.*)\(([\d\s-]+)\)$/); return m && m[1] ? m[1].trim() : s; };
  C.splitSidoSgg = (full) => {
    const tk = full.trim().split(' ');
    const sido = C.shortSido(tk[0] + ' x').split(' ')[0];
    const sgg = [];
    for (const w of tk.slice(1)) { if (/[시군구]$/.test(w)) sgg.push(w); else break; }
    return { sido, sgg: sgg.join(' ') || sido };
  };
  C.ym = (d) => d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0');
  C.ymText = (s) => s.slice(0, 4) + '년' + s.slice(4) + '월';
  C.prevYm = (d) => C.ym(new Date(d.getFullYear(), d.getMonth() - 1, 1));
  // 실거래 등기일자(rgstDate, 예 "25.12.26") → "2025-12-26". 비어 있으면 '' (미등기)
  C.rgstDate = (s) => {
    const m = String(s || '').trim().match(/^(\d{2,4})\.(\d{1,2})\.(\d{1,2})$/);
    if (!m) return String(s || '').trim();
    const y = m[1].length === 2 ? 2000 + +m[1] : +m[1];
    return y + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
  };
  // 주용도 → 실거래 용도 키 ("숙박시설" → "숙박", "제2종근린생활시설" → "근린생활", 아파트·공동주택 → "아파트")
  C.useKey = (s) => {
    s = String(s || '').replace(/，|、/g, ',').split(',')[0].trim();
    if (!s) return '';
    if (/아파트|주택/.test(s)) return '아파트';
    return s.replace(/\(.*$/, '').replace(/제[12]종|시설|\s/g, '');
  };
  // 시점수정에 쓸 지수 종류. 전유부 용도를 먼저 보고, 없으면 표제부 용도를 본다.
  // '아파트' | '연립다세대' → 매매가격지수(월), '집합상가' | '오피스' → 임대동향 자본수익률(분기). 모르면 ''
  C.indexKind = (...groups) => {
    for (const g0 of groups) {
      const s = [].concat(g0).filter(Boolean).join(',');
      if (!s) continue;
      if (/지식산업센터|아파트형\s*공장/.test(s)) return '오피스';
      if (/아파트/.test(s)) return '아파트';
      if (/연립|다세대/.test(s)) return '연립다세대';
      if (/근린생활|판매시설|상가|소매점|음식점/.test(s)) return '집합상가';
    }
    return '';
  };
  // 분기 (년, 분기) 도구
  C.qOf = (d) => [d.getFullYear(), Math.floor(d.getMonth() / 3) + 1];
  C.qKey = (y, q) => y * 10 + q;
  C.qStart = (y, q) => new Date(y, 3 * q - 3, 1);
  C.qEnd = (y, q) => new Date(y, 3 * q, 0);
  C.qNext = (y, q) => (q < 4 ? [y, q + 1] : [y + 1, 1]);
  C.qPrev = (y, q) => (q > 1 ? [y, q - 1] : [y - 1, 4]);
  C.qText = (y, q) => y + '년 ' + String(q).padStart(2, '0') + '분기';
  const DAY = 864e5;
  const days = (a, b) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / DAY);
  // 분기 통계는 분기 끝 다음 달 25일 발표된 것으로 본다
  C.qPublished = (y, q, asof) => new Date(y, 3 * q, 25) <= asof;
  // 자본수익률(분기, %) 일할 누적. rateOf(y,q) → { r: 소수 2자리 %, src: [y,q] } (src 는 실제 쓴 분기)
  // 거래일·기준시점일을 모두 넣어 일수를 센다. 돌려줌: { f, terms[], rows[] }
  C.capitalFactor = (deal, base, rateOf) => {
    let v = 1;
    const terms = [], rows = [];
    let [y, q] = C.qOf(deal);
    const end = C.qKey(...C.qOf(base));
    while (C.qKey(y, q) <= end) {
      const s = C.qStart(y, q), e = C.qEnd(y, q);
      const dim = days(s, e) + 1;
      const a = deal > s ? deal : s, b = base < e ? base : e;
      const n = days(a, b) + 1;
      const { r, src, reg } = rateOf(y, q);
      v *= 1 + r / 100 * n / dim;
      const rr = +(Math.abs(r) / 100).toFixed(6);
      terms.push('(1' + (r < 0 ? '-' : '+') + rr + (n !== dim ? '*' + n + '/' + dim : '') + ')');
      rows.push({ y, q, r, src, reg, n, dim });
      [y, q] = C.qNext(y, q);
    }
    return { f: C.round(v, 5), terms, rows };
  };
  // 상업업무용 지번은 일부가 * 로 가려질 수 있음 (예 "1***") → 가려지지 않은 앞부분만 비교
  C.jibunMatch = (api, jb) => {
    api = String(api || '').trim();
    if (api === jb) return true;
    const p = api.indexOf('*');
    return p >= 0 && jb.startsWith(api.slice(0, p));
  };
  C.fmtDate = (d, sep = '.') => d.getFullYear() + sep + String(d.getMonth() + 1).padStart(2, '0') + sep + String(d.getDate()).padStart(2, '0');
  C.parseDate = (s) => { const m = String(s || '').match(/(\d{4})\D?(\d{1,2})\D?(\d{1,2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };

  g.Calc = C;
})(window);
