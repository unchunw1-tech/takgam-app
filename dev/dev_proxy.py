"""로컬 시험용 중계 서버 (worker/worker.js 와 같은 경로). 키는 환경변수에서 읽는다.
usage: DATA_GO_KEY=... VWORLD_KEY=... RONE_KEY=... python dev_proxy.py [port]
"""
import os, sys, time, urllib.parse, urllib.request
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

ROUTES = {
    'data': ('https://apis.data.go.kr/', ['1613000/BldRgstHubService/', '1741000/StanReginCd/', '1613000/RTMSDataSvcAptTrade/', '1613000/RTMSDataSvcNrgTrade/', '1613000/RTMSDataSvcRHTrade/']),
    'vworld': ('https://api.vworld.kr/', ['ned/data/getApartHousingPriceAttr']),
    'rone': ('https://www.reb.or.kr/', ['r-one/openapi/SttsApiTblData.do']),
}


class H(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header('Access-Control-Allow-Origin', self.headers.get('Origin') or '*')
        self.send_header('Access-Control-Allow-Headers', 'X-App-Token')
        self.send_header('Access-Control-Allow-Methods', 'GET, OPTIONS')

    def do_OPTIONS(self):
        self.send_response(204); self._cors(); self.end_headers()

    def do_GET(self):
        u = urllib.parse.urlsplit(self.path)
        parts = u.path.split('/')
        svc, path = parts[1], '/'.join(parts[2:])
        if svc == 'ping':
            return self._send(200, b'{"error":"ok"}', 'application/json')
        if svc not in ROUTES or not any(path.startswith(p) for p in ROUTES[svc][1]):
            return self._send(404, b'{"error":"bad path"}', 'application/json')
        qs = u.query
        up = os.environ.get('UPSTREAM_' + svc.upper())   # 다른 중계 서버로 넘김(시험용)
        if up:
            r = urllib.request.urlopen(up.rstrip('/') + self.path, timeout=90)
            return self._send(r.status, r.read(), r.headers.get('Content-Type') or 'text/plain')
        fx = self._fixture(svc, path, urllib.parse.parse_qs(qs))
        if fx is not None:
            return self._send(200, fx, 'text/xml; charset=utf-8')
        if svc == 'data':
            k = os.environ['DATA_GO_KEY']
            k = k if '%' in k else urllib.parse.quote(k, safe='')
            qs = 'serviceKey=' + k + ('&' + qs if qs else '')
        elif svc == 'vworld':
            qs += '&key=' + urllib.parse.quote(os.environ.get('VWORLD_KEY', '')) + '&domain=' + urllib.parse.quote(os.environ.get('VWORLD_DOMAIN', 'http://localhost'), safe='')
        else:
            qs = 'KEY=' + urllib.parse.quote(os.environ['RONE_KEY']) + ('&' + qs if qs else '')
        target = ROUTES[svc][0] + path + '?' + qs
        for i in range(3):
            try:
                r = urllib.request.urlopen(urllib.request.Request(target, headers={'User-Agent': 'Mozilla/5.0'}), timeout=60)
                return self._send(r.status, r.read(), r.headers.get('Content-Type') or 'text/plain')
            except urllib.error.HTTPError as e:
                return self._send(e.code, e.read(), 'text/plain')
            except Exception:
                time.sleep(0.8)
        self._send(502, b'{"error":"upstream"}', 'application/json')

    def _fixture(self, svc, path, q):
        """키가 없는 서비스는 dev/fixtures 견본으로 답한다(시험용)."""
        need = {'data': 'DATA_GO_KEY', 'vworld': 'VWORLD_KEY', 'rone': 'RONE_KEY'}[svc]
        if os.environ.get(need):
            return None
        d = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures')
        if svc == 'vworld':
            name = 'vworld.xml'
        elif svc == 'rone':
            name = 'rone_series.xml' if 'CLS_ID' in q else 'rone_list.xml'
        elif 'StanReginCd' in path:
            name = 'region.xml'
        elif path.endswith('getBrTitleInfo'):
            name = 'title.xml'
        elif path.endswith('getBrExposPubuseAreaInfo'):
            name = 'unit.xml'
        elif 'RHTrade' in path:
            name = 'rh_%s.xml' % q.get('DEAL_YMD', [''])[0]
        elif 'NrgTrade' in path:
            name = 'nrg_%s.xml' % q.get('DEAL_YMD', [''])[0]
        elif 'RTMS' in path:
            name = 'rtms_%s.xml' % q.get('DEAL_YMD', [''])[0]
        else:
            return None
        p = os.path.join(d, name)
        if not os.path.exists(p):
            return b'<?xml version="1.0"?><response><header><resultCode>000</resultCode></header><body><items/><totalCount>0</totalCount></body></response>'
        return open(p, 'rb').read()

    def _send(self, code, body, ctype):
        self.send_response(code); self._cors()
        self.send_header('Content-Type', ctype); self.send_header('Content-Length', str(len(body)))
        self.end_headers(); self.wfile.write(body)

    def log_message(self, fmt, *a):
        sys.stderr.write(time.strftime('%H:%M:%S ') + (fmt % a).split('serviceKey')[0][:150] + '\n')


ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1]) if len(sys.argv) > 1 else 8787), H).serve_forever()
