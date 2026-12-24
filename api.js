// 공공 API 조회 (매크로 UnitAutoFill.bas 의 순서·규칙을 그대로 옮김). 모든 요청은 중계 서버를 거친다.
(function (g) {
  const C = g.Calc;
  const A = {};
  const BLD = 'data/1613000/BldRgstHubService';
  const REGION = 'data/1741000/StanReginCd/getStanReginCdList';
  const RTMS = 'data/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade';
  const NRG = 'data/1613000/RTMSDataSvcNrgTrade/getRTMSDataSvcNrgTrade';
  const RH = 'data/1613000/RTMSDataSvcRHTrade/getRTMSDataSvcRHTrade';     // 연립다세대 매매   // 상업업무용 부동산 매매 (숙박·근생·업무 등)
  const RONE = 'rone/r-one/openapi/SttsApiTblData.do';
  // 물건 유형별 시점수정 지수 (C.indexKind 가 고름)
  const HOUSE_TBL = { 아파트: 'A_2024_00045', 연립다세대: 'A_2024_00080' };   // (월) 매매가격지수_아파트 / _연립/다세대
  // 임대동향 수익률(분기)_집합 상가 / _오피스. 상권 개편 때마다 표가 새로 생긴다 → [시작년, 시작분기, 통계표ID]
  // R-ONE 에 새 표('임대동향 수익률(분기)(20xx년x분기~)_…')가 생기면 여기에 한 줄 더한다.
  const CAP_TBL = {
    집합상가: [[2013, 1, 'A_2024_00349'], [2017, 1, 'A_2024_00353'], [2019, 1, 'A_2024_00357'], [2020, 1, 'A_2024_00361'],
      [2021, 1, 'A_2024_00365'], [2022, 1, 'A_2024_00369'], [2024, 3, 'T246393134978815'], [2026, 3, 'T265693143819594']],
    오피스: [[2013, 1, 'A_2024_00346'], [2017, 1, 'A_2024_00350'], [2019, 1, 'A_2024_00354'], [2020, 1, 'A_2024_00358'],
      [2021, 1, 'A_2024_00362'], [2022, 1, 'A_2024_00366'], [2024, 3, 'T245883135037859'], [2026, 3, 'T266013143663322']],
  };
  const CAP_ITM = '100003';   // 자본수익률
  const IDX_NAME = { 아파트: '아파트 매매가격지수', 연립다세대: '연립다세대 매매가격지수', 집합상가: '집합상가 자본수익률', 오피스: '오피스 자본수익률' };
  A.IDX_NAME = IDX_NAME;
  const VW = 'vworld/ned/data/getApartHousingPriceAttr';

  A.log = [];
  const tx = (node, tag) => { const e = node.getElementsByTagName(tag)[0]; return e ? e.textContent.trim() : ''; };
  A.tx = tx;
  const enc = encodeURIComponent;

  async function getXml(path, qs, label) {
    const cfg = g.App.settings();
    if (!cfg.proxy) throw new Error('설정에서 중계 서버 주소를 먼저 넣어 주세요.');
    const url = cfg.proxy.replace(/\/+$/, '') + '/' + path + '?' + qs;
    let txt = '', status = 0;
    for (let i = 1; i <= 3; i++) {
      let fatal = '';
      try {
        const r = await fetch(url, { headers: cfg.token ? { 'X-App-Token': cfg.token } : {} });
        status = r.status;
        txt = await r.text();
        A.log.push({ t: new Date().toLocaleTimeString(), label, status, body: txt.slice(0, 600) });
        if (txt.trim() && !txt.includes('SERVICETIMEOUT') && txt.trim().startsWith('<')) break;
        if (txt.trim().startsWith('{')) { try { fatal = JSON.parse(txt).error || ''; } catch (_) {} }
      } catch (e) {
        A.log.push({ t: new Date().toLocaleTimeString(), label, status, body: '통신 오류: ' + e.message });
      }
      if (fatal) throw new Error(label + ': ' + fatal);
      await new Promise((r) => setTimeout(r, 1500));
    }
    if (!txt.trim().startsWith('<')) throw new Error(label + ': 서버 응답이 없습니다. 잠시 후 다시 시도하세요.');
    const doc = new DOMParser().parseFromString(txt, 'text/xml');
    // 오류 확인 (CheckApiError)
    const auth = tx(doc, 'returnAuthMsg');
    if (auth) throw new Error(label + ': 공공데이터포털 오류 - ' + auth + ' (' + tx(doc, 'errMsg') + ')');
    if (tx(doc, 'status') === 'ERROR' && !tx(doc, 'code').includes('NOT_FOUND')) throw new Error(label + ': VWorld 오류 - ' + tx(doc, 'text'));
    const code = tx(doc, 'resultCode').toUpperCase();
    if (/KEY|INVALID|DOMAIN|LIMIT/.test(code) || code.startsWith('ERROR')) throw new Error(label + ': ' + tx(doc, 'resultMsg') + ' (' + code + ')');
    const rc = tx(doc, 'CODE');
    if (rc && !rc.startsWith('INFO')) throw new Error('R-ONE 오류: ' + tx(doc, 'MESSAGE') + ' (' + rc + ')');
    return doc;
  }

  async function items(path, qs, label) {
    const out = [];
    for (let pg = 1; pg <= 20; pg++) {
      const doc = await getXml(path, qs + '&numOfRows=500&pageNo=' + pg, label);
      const total = +tx(doc, 'totalCount') || 0;
      const its = [...doc.getElementsByTagName('item')];
      out.push(...its);
      if (!its.length || out.length >= total) break;
    }
    return out;
  }

  // 지번 → PNU (FindPnuByRegion)
  A.findPnu = async (addr) => {
    const tk = addr.replace(/번지/g, '').replace(/,/g, ' ').trim().split(/\s+/);
    let n = tk.length - 1;
    if (n < 1) throw new Error("주소를 '읍면동(리) 지번' 형식으로 입력하세요.");
    let jb = tk[n--], san = false;
    if (tk[n] === '산') { san = true; n--; }
    if (jb.startsWith('산')) { san = true; jb = jb.slice(1); }
    if (n < 0) throw new Error('읍면동(리) 이름이 없습니다.');
    const [b, j] = jb.split('-');
    const bun = parseInt(b, 10), ji = parseInt(j || '0', 10);
    if (!(bun > 0)) throw new Error('지번을 읽지 못했습니다: ' + jb);
    let best = '', bestNm = '', bestScore = 0, ties = 0, cand = [];
    const tries = n >= 1 ? [tk[n - 1] + ' ' + tk[n], tk[n]] : [tk[n]];
    for (const q of tries) {
      const doc = await getXml(REGION, 'type=xml&pageNo=1&numOfRows=300&flag=Y&locatadd_nm=' + enc(q), '법정동코드 (' + q + ')');
      for (const rw of doc.getElementsByTagName('row')) {
        const nm = tx(rw, 'locatadd_nm');
        if (nm === tk[n] || nm.endsWith(' ' + tk[n])) {
          let sc = 0;
          for (let i = 0; i <= n; i++) if (nm.includes(tk[i])) sc++;
          if (sc > bestScore) { bestScore = sc; best = tx(rw, 'region_cd'); bestNm = nm; ties = 1; cand = [nm]; }
          else if (sc === bestScore) { ties++; cand.push(nm); }
        }
      }
      if (best) break;
    }
    if (!best) throw new Error('법정동을 찾지 못했습니다: ' + addr);
    if (ties > 1) throw new Error('같은 이름의 지역이 여러 곳입니다. 시·군·구까지 입력하세요: ' + cand.slice(0, 6).join(', '));
    return {
      pnu: best + (san ? '2' : '1') + String(bun).padStart(4, '0') + String(ji).padStart(4, '0'),
      regionNm: bestNm,
      matched: bestNm + ' ' + (san ? '산' : '') + bun + (ji > 0 ? '-' + ji : ''),
      jibun: String(bun) + (ji > 0 ? '-' + ji : ''),
    };
  };

  const bldQs = (pnu) => 'sigunguCd=' + pnu.slice(0, 5) + '&bjdongCd=' + pnu.slice(5, 10) + '&platGbCd=' + (pnu[10] === '2' ? '1' : '0') +
    '&bun=' + pnu.slice(11, 15) + '&ji=' + pnu.slice(15, 19);

  async function housePrice(pnu, dongNm, hoNm) {
    const y0 = new Date().getFullYear();
    for (let y = y0; y >= y0 - 2; y--) {
      try {
        const doc = await getXml(VW, 'pnu=' + pnu + '&stdrYear=' + y + '&dongNm=' + enc(C.digits(dongNm)) + '&hoNm=' + enc(hoNm.replace('호', '')) +
          '&format=xml&numOfRows=100&pageNo=1', '공동주택가격 ' + y);
        for (const f of doc.getElementsByTagName('field')) {
          if (C.dongMatch(tx(f, 'dongNm'), dongNm) && tx(f, 'hoNm').replace('호', '') === hoNm.replace('호', '')) return +tx(f, 'pblntfPc') || 0;
        }
      } catch (e) { return 0; }   // VWorld 키가 없거나 오류면 공동주택가격만 빠짐
    }
    return 0;
  }

  async function unitInfo(pnu, dong, ho) {
    const q = bldQs(pnu);
    let its = await items(BLD + '/getBrExposPubuseAreaInfo', q + '&hoNm=' + enc(ho), '전유공용 ' + ho);
    if (!its.length) its = await items(BLD + '/getBrExposPubuseAreaInfo', q + '&hoNm=' + enc(ho + '호'), '전유공용 ' + ho + '호');
    let ex = 0, pub = 0, etc = 0, flr = '', hoNm = '', dongNm = '', purp = '';
    for (const it of its) {
      if (C.dongMatch(tx(it, 'dongNm'), dong) && tx(it, 'exposPubuseGbCdNm') === '전유') {
        ex += +tx(it, 'area') || 0;
        if (!flr) { flr = tx(it, 'flrNoNm'); hoNm = tx(it, 'hoNm'); dongNm = tx(it, 'dongNm'); purp = [tx(it, 'mainPurpsCdNm'), tx(it, 'etcPurps')].filter(Boolean).join(','); }
      }
    }
    if (!ex) throw new Error('전유부에서 ' + dong + ' ' + ho + '호를 찾지 못했습니다.');
    for (const it of its) {
      if (C.dongMatch(tx(it, 'dongNm'), dong) && tx(it, 'exposPubuseGbCdNm') === '공용') {
        const f = tx(it, 'flrNoNm'), nm = tx(it, 'etcPurps');
        if ((f === flr || f === '각층') && !C.isEtcCommon(nm)) pub += +tx(it, 'area') || 0; else etc += +tx(it, 'area') || 0;
      }
    }
    const hoTxt = hoNm + (hoNm.endsWith('호') ? '' : '호');
    return {
      label: C.floorText(flr) + ' 제' + hoTxt,
      excl: C.round(ex, 4), common: C.round(pub, 4), etcCommon: C.round(etc, 4),
      price: await housePrice(pnu, dongNm, hoNm),
      dongNm, hoTxt,
      purpose: purp,   // 전유부 용도 (시점수정 지수 고를 때 씀)
    };
  }

  function unitPurpose(t) {
    const m = tx(t, 'mainPurpsCdNm'), e = tx(t, 'etcPurps');
    if ((m === '공동주택' || !m) && e) return e.includes('아파트') ? '아파트' : e.replace('，', ',').split(',')[0];
    return m;
  }

  // 대장 자동입력 (AutoFillUnit)
  A.fetchBuilding = async (addr, dong, hoRaw, progress) => {
    const hos = C.splitHo(hoRaw);
    if (!addr || !hos.length) throw new Error('지번주소와 호수를 입력하세요. 예) 서초구 우면동 753 / 106동 / 1804');
    progress('지번 찾는 중');
    const P = await A.findPnu(addr);
    progress('표제부 조회 중');
    const titles = await items(BLD + '/getBrTitleInfo', bldQs(P.pnu), '표제부');
    if (!titles.length) throw new Error('이 지번에 건축물대장(표제부)이 없습니다: ' + P.matched);
    let title = null;
    for (const t of titles) {
      if (tx(t, 'mainAtchGbCdNm') === '주건축물' && C.dongMatch(tx(t, 'dongNm'), dong)) {
        if (dong || (+tx(t, 'hhldCnt') || 0) + (+tx(t, 'hoCnt') || 0) > 0 || !title) title = t;
        if (dong) break;
      }
    }
    if (!title) throw new Error("표제부에서 '" + dong + "'을(를) 찾지 못했습니다. 동 이름을 확인하세요.");
    const units = [];
    for (const ho of hos) { progress('전유공용 조회 중 (' + ho + ')'); units.push(await unitInfo(P.pnu, dong, ho)); }

    const jibun = tx(title, 'platPlc').replace('번지', '').trim();
    let road = tx(title, 'newPlatPlc');
    if (road.includes(' (')) road = road.slice(0, road.indexOf(' ('));
    road = road.trim();
    const dongNm = tx(title, 'dongNm');
    let bld = tx(title, 'bldNm');
    if (dongNm && !bld.includes(dongNm)) bld = (bld + ' ' + dongNm).trim();
    let roof = (tx(title, 'etcRoof') || tx(title, 'roofCdNm')).replace(/[()]/g, '');
    if (roof && !roof.endsWith('지붕')) roof += '지붕';
    const purp = unitPurpose(title);
    const hh = +tx(title, 'hhldCnt') || 0, hc = +tx(title, 'hoCnt') || 0;
    const apr = tx(title, 'useAprDay');
    return {
      pnu: P.pnu, matched: P.matched, regionNm: P.regionNm, jibunNo: P.jibun,
      addrFull: jibun, road,
      bldName: bld, complex: tx(title, 'bldNm'), dongNm,
      approval: /^\d{8}$/.test(apr) ? apr.slice(0, 4) + '-' + apr.slice(4, 6) + '-' + apr.slice(6) : '',
      struct: (tx(title, 'etcStrct') || tx(title, 'strctCdNm')) + (roof ? ' ' + roof : ''),
      purpose: purp,
      purposeAll: [tx(title, 'mainPurpsCdNm'), tx(title, 'etcPurps')].filter(Boolean).join(','),   // 표제부 주용도+기타용도
      floors: '지상' + (+tx(title, 'grndFlrCnt') || 0) + '층',
      households: [dongNm, purp, hh ? hh + '세대' : hc ? hc + '호' : ''].filter(Boolean).join(' '),
      estJibun: C.shortSido(jibun), estRoad: C.roadShort(road),
      units,
    };
  };

  // 지수 (LoadPriceIndex). kind: '아파트' | '연립다세대'
  // 지역은 아파트 표에서 구 → 시 → 시도 순으로 찾는다. 연립다세대 표는 권역까지만 있어서
  // 아파트 표에서 찾은 경로(예 서울>강남지역>동남권>서초구)의 가장 긴 앞부분을 연립다세대 표에서 고른다.
  async function loadIndex(kind, sido, sgg, startDt, baseDt) {
    const tbl = HOUSE_TBL[kind], name = IDX_NAME[kind];
    const ym1 = C.ym(baseDt), ym0 = C.ym(new Date(baseDt.getFullYear(), baseDt.getMonth() - 3, 1));
    const listQs = (t) => 'Type=xml&STATBL_ID=' + t + '&DTACYCLE_CD=MM&START_WRTTIME=' + ym0 + '&END_WRTTIME=' + ym1 + '&pIndex=1&pSize=1000';
    let doc = await getXml(RONE, listQs(HOUSE_TBL.아파트), '아파트 매매가격지수 지역목록');
    const p = sgg.lastIndexOf(' ');
    const si = p > 0 ? sgg.slice(0, p) : '', lastGu = p > 0 ? sgg.slice(p + 1) : sgg;
    let hit = null, hitSi = null, hitSido = null;
    for (const rw of doc.getElementsByTagName('row')) {
      const nm = tx(rw, 'CLS_NM'), full = tx(rw, 'CLS_FULLNM');
      const r = { cid: tx(rw, 'CLS_ID'), full };
      if (full.startsWith(sido)) {
        if (nm === lastGu && (!si || full.includes(si))) hit = { ...r, label: '@ ' + sgg };
        if (si && nm === si && !hitSi) hitSi = { ...r, label: '@ ' + si };
        if (full === sido && !hitSido) hitSido = { ...r, label: '@' };
      }
    }
    hit = hit || hitSi || hitSido;
    if (!hit) throw new Error(name + "에서 '" + sido + ' ' + sgg + "' 지역을 찾지 못했습니다.");
    let { cid, label } = hit;
    if (kind !== '아파트') {
      doc = await getXml(RONE, listQs(tbl), name + ' 지역목록');
      const have = {};
      for (const rw of doc.getElementsByTagName('row')) have[tx(rw, 'CLS_FULLNM')] = tx(rw, 'CLS_ID');
      const parts = hit.full.split('>');
      cid = '';
      for (let n = parts.length; n >= 1 && !cid; n--) {
        const pre = parts.slice(0, n).join('>');
        if (have[pre]) { cid = have[pre]; label = n > 1 ? '@ ' + parts.slice(1, n).join(' ') : '@'; }
      }
      if (!cid) throw new Error(name + "에서 '" + hit.full + "' 지역을 찾지 못했습니다.");
    }
    doc = await getXml(RONE, 'Type=xml&STATBL_ID=' + tbl + '&DTACYCLE_CD=MM&CLS_ID=' + cid + '&START_WRTTIME=' +
      C.ym(new Date(startDt.getFullYear(), startDt.getMonth() - 3, 1)) + '&END_WRTTIME=' + ym1 + '&pIndex=1&pSize=200', name + ' ' + label);
    const idx = {};
    let latest = '';
    for (const rw of doc.getElementsByTagName('row')) {
      const k = tx(rw, 'WRTTIME_IDTFR_ID');
      idx[k] = C.round(+tx(rw, 'DTA_VAL'), 1);
      if (k > latest) latest = k;
    }
    if (!latest) throw new Error(name + ' 자료가 없습니다: ' + label);
    return { idx, latest, label };
  }

  // 임대동향 자본수익률(분기). kind: '집합상가' | '오피스'. 지역은 시도 단위(상권은 주소로 알 수 없음), 없으면 전국.
  // 돌려줌: { rates: {분기키: {지역: %}}, region, rateOf(y,q,base) }
  async function loadCapital(kind, sido, startDt, baseDt) {
    const name = IDX_NAME[kind];
    const tbls = CAP_TBL[kind];
    const from = C.qKey(...C.qPrev(...C.qPrev(...C.qOf(startDt)))), to = C.qKey(...C.qOf(baseDt));
    const rates = {};
    for (let i = 0; i < tbls.length; i++) {
      const s = C.qKey(tbls[i][0], tbls[i][1]), e = i + 1 < tbls.length ? C.qKey(tbls[i + 1][0], tbls[i + 1][1]) - 1 : 99999;
      if (e < from || s > to) continue;
      for (let pg = 1; pg <= 10; pg++) {
        const doc = await getXml(RONE, 'Type=xml&STATBL_ID=' + tbls[i][2] + '&DTACYCLE_CD=QY&ITM_ID=' + CAP_ITM + '&pIndex=' + pg + '&pSize=1000', name + ' ' + tbls[i][2] + ' ' + pg);
        const rows = [...doc.getElementsByTagName('row')];
        for (const rw of rows) {
          const full = tx(rw, 'CLS_FULLNM');
          if (full.includes('>') || tx(rw, 'ITM_NM') !== '자본수익률') continue;   // 시도·전국만
          const w = tx(rw, 'WRTTIME_IDTFR_ID');
          const k = C.qKey(+w.slice(0, 4), +w.slice(4));
          (rates[k] = rates[k] || {})[full] = C.round(+tx(rw, 'DTA_VAL'), 2);
        }
        if (!rows.length || pg * 1000 >= (+tx(doc, 'list_total_count') || 0)) break;
      }
    }
    // 시도 이름: '광주' 는 2026년3분기~ 표에서 '전남광주' 처럼 합쳐 나오기도 함
    const regOf = (tbl) => tbl ? Object.keys(tbl).find((n) => n === sido) || Object.keys(tbl).find((n) => n !== '전국' && n.includes(sido)) || '' : '';
    const have = (y, q) => !!rates[C.qKey(y, q)];
    let last = C.qOf(baseDt);
    for (let i = 0; !(C.qPublished(...last, baseDt) && have(...last)); i++) {
      if (i > 12) throw new Error(name + ': 기준시점 무렵 발표된 자료가 없습니다.');
      last = C.qPrev(...last);
    }
    const rateOf = (y, q) => {
      const src = C.qPublished(y, q, baseDt) && have(y, q) ? [y, q] : last;
      const tbl = rates[C.qKey(...src)];
      const reg = regOf(tbl) || (tbl && tbl['전국'] !== undefined ? '전국' : '');
      if (!reg) throw new Error(name + ': ' + C.qText(...src) + ' ' + sido + ' 자료가 없습니다.');
      return { r: tbl[reg], src, reg };
    };
    return { rateOf, last, region: regOf(rates[C.qKey(...last)]) || '전국' };
  }

  const pick = (I, d) => { const want = C.prevYm(d); const use = I.idx[want] !== undefined ? want : I.latest; return { want, use, v: I.idx[use] }; };

  // 실거래 사례 (FetchTradeCases)
  A.fetchCases = async (b, baseDt, area, yrs, pct, progress) => {
    const startDt = new Date(baseDt.getFullYear() - yrs, baseDt.getMonth(), baseDt.getDate());
    const lawd = b.pnu.slice(0, 5);
    const { sido, sgg } = C.splitSidoSgg(b.regionNm);
    // 물건 유형 → 지수 (전유부 용도 우선, 없으면 표제부). 판별 못 하면 시점수정치 1.00000 + 안내(직접 입력)
    const idxKind = C.indexKind((b.units || []).map((u) => u.purpose), b.purposeAll, b.purpose);
    const isCap = idxKind === '집합상가' || idxKind === '오피스';
    let I = null, K = null, idxErr = '';
    if (!idxKind) idxErr = "물건 유형을 판별하지 못했습니다(주용도 '" + (b.purposeAll || b.purpose || '없음') + "'). 아파트·연립다세대·집합상가·지식산업센터만 자동으로 계산합니다. 사례마다 시점수정치를 직접 넣어 주세요.";
    else {
      progress(IDX_NAME[idxKind] + ' 조회 중');
      try {
        if (isCap) K = await loadCapital(idxKind, sido, startDt, baseDt);
        else I = await loadIndex(idxKind, sido, sgg, startDt, baseDt);
      } catch (e) { idxErr = e.message; }
    }
    const regionLabel = I ? I.label.replace('@', b.regionNm.trim().split(' ')[0]) : K ? K.region : '';
    const bp = I ? pick(I, baseDt) : null;
    const bc = K ? K.rateOf(...C.qOf(baseDt)) : null;
    // 주용도가 아파트·공동주택이 아니면 상업업무용 실거래로 조회 (매크로와 같은 규칙)
    // 연립·다세대(지수 판별과 같은 규칙)는 연립다세대 매매 실거래로 조회
    const useKey = C.useKey(b.purpose);
    const isRh = idxKind === '연립다세대';
    const isNrg = !isRh && !!useKey && useKey !== '아파트';
    const src = isRh ? RH : isNrg ? NRG : RTMS;
    const srcName = isRh ? '실거래(연립다세대) ' : isNrg ? '실거래(상업업무용) ' : '실거래 ';
    const srcApi = isRh ? '국토교통부_연립다세대 매매 실거래가 자료' : '국토교통부_상업업무용 부동산 매매 실거래가 자료';
    const bYear = +(b.approval || '').slice(0, 4) || 0;
    const months = [];
    for (let d = new Date(startDt.getFullYear(), startDt.getMonth(), 1); d <= new Date(baseDt.getFullYear(), baseDt.getMonth(), 1); d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push(C.ym(d));
    const list = [];
    let done = 0;
    const work = months.slice();
    async function worker() {
      while (work.length) {
        const ym = work.shift();
        let its;
        try {
          its = await items(src, 'LAWD_CD=' + lawd + '&DEAL_YMD=' + ym, srcName + ym);
        } catch (e) {
          if ((isNrg || isRh) && /NOT_REGISTERED/.test(e.message)) e.message += " — 공공데이터포털에서 '" + srcApi + "'를 활용신청하세요(승인 후 반영까지 1~2시간 걸릴 수 있음).";
          if ((isNrg || isRh) && /지원하지 않는 경로/.test(e.message)) e.message += ' — 중계 서버(Cloudflare Worker)에 새 worker/worker.js 를 붙여 넣고 다시 배포하세요.';
          throw e;
        }
        progress('실거래 조회 중 ' + ++done + '/' + months.length);
        for (const it of its) {
          if (!matchTrade(it, b, isNrg, useKey, bYear)) continue;
          const d = new Date(+tx(it, 'dealYear'), +tx(it, 'dealMonth') - 1, +tx(it, 'dealDay'));
          const a = +tx(it, isNrg ? 'buildingAr' : 'excluUseAr');   // 상업업무용 집합건물은 건물면적 = 전용면적
          if (!(d > startDt && d <= baseDt && Math.abs(a - area) <= area * pct / 100 + 1e-6)) continue;
          const amt = +tx(it, 'dealAmount').replace(/,/g, '') * 10000;
          const tp = I ? pick(I, d) : null;
          const cf = K ? C.capitalFactor(d, baseDt, K.rateOf) : null;
          const f = tp ? C.round(bp.v / tp.v, 5) : cf ? cf.f : 1;
          const unit = C.round(amt / a, 0);
          const fl = tx(it, 'floor'), dongA = isNrg || isRh ? '' : tx(it, 'aptDong');
          const rg = tx(it, 'rgstDate');
          list.push({
            date: C.fmtDate(d, '-'), dong: dongA, floor: fl, area: a, amt, unit, f, adj: C.round(unit * f, 0),
            name: ((isNrg ? nrgName(it, b) : isRh ? (tx(it, 'mhouseNm') || b.complex || '연립다세대') : C.aptName(tx(it, 'aptNm'))) + ' ' + (dongA ? dongA + '동 ' : '') + (fl ? fl + '층' : '')).trim(),
            // 등기일자. '' 이면 미등기. 상업업무용은 등기일자를 주지 않아 표시하지 않음(undefined)
            rgst: isNrg && !rg ? undefined : C.rgstDate(rg),
            jibun: isNrg ? tx(it, 'jibun') : b.jibunNo,
            idxT: tp ? tp.v : null, idxB: bp ? bp.v : null,
            note: tp ? indexNote(idxKind, regionLabel, d, baseDt, tp, bp, f) : cf ? capitalNote(idxKind, d, baseDt, cf) : '',
          });
        }
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    list.sort((x, y) => x.adj - y.adj || x.date.localeCompare(y.date));
    return {
      list, idxErr, regionLabel, idxKind,
      summary: {
        start: C.fmtDate(new Date(startDt.getTime() + 864e5)), base: C.fmtDate(baseDt), yrs, pct, idxName: IDX_NAME[idxKind] || '',
        baseIdx: bp ? C.ymText(bp.use) + ' ' + bp.v.toFixed(1) : bc ? C.qText(...bc.src) + ' ' + bc.r.toFixed(2) + '%' : '',
        kind: isNrg ? '상업업무용 · ' + useKey + (bYear ? ' · 건축 ' + bYear + '년' : '') : isRh ? '연립다세대 실거래' : '',
      },
    };
  };

  // 실거래 1건이 대상 조건에 맞는지 (같은 법정동, 지번, 해제 거래 제외 / 상업업무용은 집합·용도·건축년도까지)
  function matchTrade(it, b, isNrg, useKey, bYear) {
    const umd = tx(it, 'umdNm');
    if (!umd || !b.regionNm.includes(umd) || tx(it, 'cdealType') === 'O') return false;
    if (!isNrg) return tx(it, 'jibun') === b.jibunNo;
    if (tx(it, 'buildingType') !== '집합') return false;
    if (!C.jibunMatch(tx(it, 'jibun'), b.jibunNo)) return false;
    const u = tx(it, 'buildingUse');
    if (u && useKey && !u.includes(useKey) && !useKey.includes(u)) return false;
    const by = +tx(it, 'buildYear') || 0;   // 비어 있는 거래가 많아 비어 있으면 통과
    return !(bYear && by && by !== bYear);
  }

  // 상업업무용 사례명: 지번이 대상과 같으면 대상 건물명, 가려진 지번(예 1***)이면 용도·건축년도
  function nrgName(it, b) {
    if (tx(it, 'jibun') === b.jibunNo && b.complex) return b.complex;
    const yr = tx(it, 'buildYear');
    return tx(it, 'buildingUse') + (yr ? '(' + yr + '년)' : '') + ' (지번 가려짐)';
  }

  function indexNote(kind, label, dealDt, baseDt, tp, bp, f) {
    const yy = (d) => C.fmtDate(d).slice(2);
    let s = kind + '\n지역 :' + label + '(' + yy(dealDt) + '~' + yy(baseDt) + ')\n\n';
    s += '거래시점 : ' + C.fmtDate(dealDt) + ', ' + C.ymText(tp.use) + ' 지수를 적용 함\n';
    s += bp.want === bp.use ? '기준시점 : ' + C.fmtDate(baseDt) + ', ' + C.ymText(bp.use) + ' 지수를 적용함\n'
      : '기준시점 : ' + C.fmtDate(baseDt) + ', ' + C.ymText(bp.want) + ' 지수를 적용하여야 하나 발표이전 이므로 ' + C.ymText(bp.use) + ' 지수를 적용함\n';
    s += ' ' + C.fmtDate(dealDt) + ' 매매 가격지수 (적용:' + C.ymText(tp.use) + ') : ' + tp.v.toFixed(1) + '\n';
    s += ' ' + C.fmtDate(baseDt) + ' 매매 가격지수 (적용:' + C.ymText(bp.use) + ') : ' + bp.v.toFixed(1) + '\n';
    s += ' 시점수정치 : ' + bp.v.toFixed(1) + '/' + tp.v.toFixed(1) + '≒' + f.toFixed(5);
    return s;
  }

  function capitalNote(kind, dealDt, baseDt, cf) {
    const yy = (d) => C.fmtDate(d).slice(2);
    const regs = [...new Set(cf.rows.map((x) => x.reg))].join(', ');
    let s = IDX_NAME[kind] + ' (임대동향 수익률, 분기)\n지역 :' + regs + '(' + yy(dealDt) + '~' + yy(baseDt) + ')\n\n';
    s += '거래시점 : ' + C.fmtDate(dealDt) + ', 기준시점 : ' + C.fmtDate(baseDt) + ' (분기 일수를 거래일·기준시점일 포함해 일할)\n';
    for (const x of cf.rows) {
      const same = x.src[0] === x.y && x.src[1] === x.q;
      s += ' ' + C.qText(x.y, x.q) + ' : ' + x.r.toFixed(2) + '%' + (x.n !== x.dim ? ' (' + x.n + '/' + x.dim + '일)' : '') +
        (same ? '' : ' — 발표이전 이므로 ' + C.qText(...x.src) + ' 자료를 적용함') + '\n';
    }
    s += ' 시점수정치 : ' + cf.terms.join('*') + '≒' + cf.f.toFixed(5);
    return s;
  }

  A.ping = async () => {
    const cfg = g.App.settings();
    const r = await fetch(cfg.proxy.replace(/\/+$/, '') + '/ping', { headers: cfg.token ? { 'X-App-Token': cfg.token } : {} });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
    return true;
  };

  g.Api = A;
})(window);
