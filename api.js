// 공공 API 조회 (매크로 UnitAutoFill.bas 의 순서·규칙을 그대로 옮김). 모든 요청은 중계 서버를 거친다.
(function (g) {
  const C = g.Calc;
  const A = {};
  const BLD = 'data/1613000/BldRgstHubService';
  const REGION = 'data/1741000/StanReginCd/getStanReginCdList';
  const RTMS = 'data/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade';
  const NRG = 'data/1613000/RTMSDataSvcNrgTrade/getRTMSDataSvcNrgTrade';   // 상업업무용 부동산 매매 (숙박·근생·업무 등)
  const RONE = 'rone/r-one/openapi/SttsApiTblData.do';
  const RONE_TBL = 'A_2024_00045';   // (월) 지역별 아파트 매매가격지수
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
    let ex = 0, pub = 0, etc = 0, flr = '', hoNm = '', dongNm = '';
    for (const it of its) {
      if (C.dongMatch(tx(it, 'dongNm'), dong) && tx(it, 'exposPubuseGbCdNm') === '전유') {
        ex += +tx(it, 'area') || 0;
        if (!flr) { flr = tx(it, 'flrNoNm'); hoNm = tx(it, 'hoNm'); dongNm = tx(it, 'dongNm'); }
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
      floors: '지상' + (+tx(title, 'grndFlrCnt') || 0) + '층',
      households: [dongNm, purp, hh ? hh + '세대' : hc ? hc + '호' : ''].filter(Boolean).join(' '),
      estJibun: C.shortSido(jibun), estRoad: C.roadShort(road),
      units,
    };
  };

  // 지수 (LoadPriceIndex)
  async function loadIndex(sido, sgg, startDt, baseDt) {
    const ym1 = C.ym(baseDt), ym0 = C.ym(new Date(baseDt.getFullYear(), baseDt.getMonth() - 3, 1));
    let doc = await getXml(RONE, 'Type=xml&STATBL_ID=' + RONE_TBL + '&DTACYCLE_CD=MM&START_WRTTIME=' + ym0 + '&END_WRTTIME=' + ym1 + '&pIndex=1&pSize=1000', '매매가격지수 지역목록');
    const p = sgg.lastIndexOf(' ');
    const si = p > 0 ? sgg.slice(0, p) : '', lastGu = p > 0 ? sgg.slice(p + 1) : sgg;
    let cid = '', cidSi = '', cidSido = '', label = '';
    for (const rw of doc.getElementsByTagName('row')) {
      const nm = tx(rw, 'CLS_NM'), full = tx(rw, 'CLS_FULLNM');
      if (full.startsWith(sido)) {
        if (nm === lastGu && (!si || full.includes(si))) { cid = tx(rw, 'CLS_ID'); label = '@ ' + sgg; }
        if (si && nm === si && !cidSi) cidSi = tx(rw, 'CLS_ID');
        if (full === sido && !cidSido) cidSido = tx(rw, 'CLS_ID');
      }
    }
    if (!cid && cidSi) { cid = cidSi; label = '@ ' + si; }
    if (!cid && cidSido) { cid = cidSido; label = '@'; }
    if (!cid) throw new Error("매매가격지수에서 '" + sido + ' ' + sgg + "' 지역을 찾지 못했습니다.");
    doc = await getXml(RONE, 'Type=xml&STATBL_ID=' + RONE_TBL + '&DTACYCLE_CD=MM&CLS_ID=' + cid + '&START_WRTTIME=' +
      C.ym(new Date(startDt.getFullYear(), startDt.getMonth() - 3, 1)) + '&END_WRTTIME=' + ym1 + '&pIndex=1&pSize=200', '매매가격지수 ' + label);
    const idx = {};
    let latest = '';
    for (const rw of doc.getElementsByTagName('row')) {
      const k = tx(rw, 'WRTTIME_IDTFR_ID');
      idx[k] = C.round(+tx(rw, 'DTA_VAL'), 1);
      if (k > latest) latest = k;
    }
    if (!latest) throw new Error('매매가격지수 자료가 없습니다: ' + label);
    return { idx, latest, label };
  }
  const pick = (I, d) => { const want = C.prevYm(d); const use = I.idx[want] !== undefined ? want : I.latest; return { want, use, v: I.idx[use] }; };

  // 실거래 사례 (FetchTradeCases)
  A.fetchCases = async (b, baseDt, area, yrs, pct, progress) => {
    const startDt = new Date(baseDt.getFullYear() - yrs, baseDt.getMonth(), baseDt.getDate());
    const lawd = b.pnu.slice(0, 5);
    const { sido, sgg } = C.splitSidoSgg(b.regionNm);
    let I = null, idxErr = '';
    progress('매매가격지수 조회 중');
    try { I = await loadIndex(sido, sgg, startDt, baseDt); } catch (e) { idxErr = e.message; }
    const regionLabel = I ? I.label.replace('@', b.regionNm.trim().split(' ')[0]) : '';
    const bp = I ? pick(I, baseDt) : null;
    // 주용도가 아파트·공동주택이 아니면 상업업무용 실거래로 조회 (매크로와 같은 규칙)
    const useKey = C.useKey(b.purpose);
    const isNrg = !!useKey && useKey !== '아파트';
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
          its = await items(isNrg ? NRG : RTMS, 'LAWD_CD=' + lawd + '&DEAL_YMD=' + ym, (isNrg ? '실거래(상업업무용) ' : '실거래 ') + ym);
        } catch (e) {
          if (isNrg && /NOT_REGISTERED/.test(e.message)) e.message += " — 공공데이터포털에서 '국토교통부_상업업무용 부동산 매매 실거래가 자료'를 활용신청하세요.";
          if (isNrg && /지원하지 않는 경로/.test(e.message)) e.message += ' — 중계 서버(Cloudflare Worker)에 새 worker/worker.js 를 붙여 넣고 다시 배포하세요.';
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
          const f = tp ? C.round(bp.v / tp.v, 5) : 1;
          const unit = C.round(amt / a, 0);
          const fl = tx(it, 'floor'), dongA = isNrg ? '' : tx(it, 'aptDong');
          const rg = tx(it, 'rgstDate');
          list.push({
            date: C.fmtDate(d, '-'), dong: dongA, floor: fl, area: a, amt, unit, f, adj: C.round(unit * f, 0),
            name: ((isNrg ? nrgName(it, b) : C.aptName(tx(it, 'aptNm'))) + ' ' + (dongA ? dongA + '동 ' : '') + (fl ? fl + '층' : '')).trim(),
            // 등기일자. '' 이면 미등기. 상업업무용은 등기일자를 주지 않아 표시하지 않음(undefined)
            rgst: isNrg && !rg ? undefined : C.rgstDate(rg),
            jibun: isNrg ? tx(it, 'jibun') : b.jibunNo,
            idxT: tp ? tp.v : null, idxB: bp ? bp.v : null,
            note: tp ? indexNote(regionLabel, d, baseDt, tp, bp, f) : '',
          });
        }
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    list.sort((x, y) => x.adj - y.adj || x.date.localeCompare(y.date));
    return {
      list, idxErr, regionLabel,
      summary: {
        start: C.fmtDate(new Date(startDt.getTime() + 864e5)), base: C.fmtDate(baseDt), yrs, pct, baseIdx: bp ? C.ymText(bp.use) + ' ' + bp.v.toFixed(1) : '',
        kind: isNrg ? '상업업무용 · ' + useKey + (bYear ? ' · 건축 ' + bYear + '년' : '') : '',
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

  function indexNote(label, dealDt, baseDt, tp, bp, f) {
    const yy = (d) => C.fmtDate(d).slice(2);
    let s = '아파트\n지역 :' + label + '(' + yy(dealDt) + '~' + yy(baseDt) + ')\n\n';
    s += '거래시점 : ' + C.fmtDate(dealDt) + ', ' + C.ymText(tp.use) + ' 지수를 적용 함\n';
    s += bp.want === bp.use ? '기준시점 : ' + C.fmtDate(baseDt) + ', ' + C.ymText(bp.use) + ' 지수를 적용함\n'
      : '기준시점 : ' + C.fmtDate(baseDt) + ', ' + C.ymText(bp.want) + ' 지수를 적용하여야 하나 발표이전 이므로 ' + C.ymText(bp.use) + ' 지수를 적용함\n';
    s += ' ' + C.fmtDate(dealDt) + ' 매매 가격지수 (적용:' + C.ymText(tp.use) + ') : ' + tp.v.toFixed(1) + '\n';
    s += ' ' + C.fmtDate(baseDt) + ' 매매 가격지수 (적용:' + C.ymText(bp.use) + ') : ' + bp.v.toFixed(1) + '\n';
    s += ' 시점수정치 : ' + bp.v.toFixed(1) + '/' + tp.v.toFixed(1) + '≒' + f.toFixed(5);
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
