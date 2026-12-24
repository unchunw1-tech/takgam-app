// 탁감 앱 중계 서버 (Cloudflare Workers)
// 휴대폰 브라우저가 직접 부를 수 없는 API(R-ONE, VWorld)와 공공데이터포털 API를 대신 불러 준다.
// 인증키는 이 코드에 넣지 않고 Workers 설정의 '변수 및 비밀(Variables and Secrets)'에 넣는다.
//   DATA_GO_KEY      공공데이터포털 일반 인증키(Decoding 또는 Encoding 둘 다 됨)
//   VWORLD_KEY       VWorld 인증키 (없으면 공동주택가격 조회만 빠짐)
//   VWORLD_DOMAIN    VWorld 키에 등록한 서비스 URL (기본 http://localhost)
//   RONE_KEY         한국부동산원 R-ONE 인증키
//   ALLOWED_ORIGINS  앱 주소(쉼표로 여러 개). 예: https://unchunw1-tech.github.io
//   APP_TOKEN        (선택) 앱 설정의 '접속 암호'와 같아야 응답한다

const ROUTES = {
  data: { base: 'https://apis.data.go.kr/', allow: ['1613000/BldRgstHubService/', '1741000/StanReginCd/', '1613000/RTMSDataSvcAptTrade/', '1613000/RTMSDataSvcNrgTrade/', '1613000/RTMSDataSvcRHTrade/'] },
  vworld: { base: 'https://api.vworld.kr/', allow: ['ned/data/getApartHousingPriceAttr'] },
  rone: { base: 'https://www.reb.or.kr/', allow: ['r-one/openapi/SttsApiTblData.do'] },
};

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    const originOk = !allowed.length || allowed.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': originOk && origin ? origin : allowed[0] || '*',
      'Access-Control-Allow-Headers': 'X-App-Token',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      Vary: 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const fail = (status, msg) => new Response(JSON.stringify({ error: msg }), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
    if (!originOk) return fail(403, '허용되지 않은 주소에서 온 요청입니다 (ALLOWED_ORIGINS).');
    if (env.APP_TOKEN && req.headers.get('X-App-Token') !== env.APP_TOKEN) return fail(401, '접속 암호가 맞지 않습니다.');

    const url = new URL(req.url);
    const [, svc, ...rest] = url.pathname.split('/');
    const path = rest.join('/');
    if (svc === 'ping') return fail(200, 'ok');
    const route = ROUTES[svc];
    if (!route || !route.allow.some((p) => path.startsWith(p))) return fail(404, '지원하지 않는 경로입니다.');

    let qs = url.search.replace(/^\?/, '');
    if (svc === 'data') {
      if (!env.DATA_GO_KEY) return fail(500, 'DATA_GO_KEY 가 설정되지 않았습니다.');
      const k = env.DATA_GO_KEY.includes('%') ? env.DATA_GO_KEY : encodeURIComponent(env.DATA_GO_KEY);
      qs = 'serviceKey=' + k + (qs ? '&' + qs : '');
    } else if (svc === 'vworld') {
      if (!env.VWORLD_KEY) return fail(500, 'VWORLD_KEY 가 설정되지 않았습니다.');
      qs += '&key=' + encodeURIComponent(env.VWORLD_KEY) + '&domain=' + encodeURIComponent(env.VWORLD_DOMAIN || 'http://localhost');
    } else if (svc === 'rone') {
      if (!env.RONE_KEY) return fail(500, 'RONE_KEY 가 설정되지 않았습니다.');
      qs = 'KEY=' + encodeURIComponent(env.RONE_KEY) + (qs ? '&' + qs : '');
    }
    const target = route.base + path + '?' + qs;
    let res;
    for (let i = 0; i < 3; i++) {
      try {
        res = await fetch(target, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (res.status < 500) break;
      } catch (e) {
        res = null;
      }
      await new Promise((r) => setTimeout(r, 800));
    }
    if (!res) return fail(502, '원 서버가 응답하지 않습니다.');
    const body = await res.arrayBuffer();
    return new Response(body, {
      status: res.status,
      headers: { ...cors, 'Content-Type': res.headers.get('Content-Type') || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  },
};
