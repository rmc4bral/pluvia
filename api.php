<?php
/**
 * Pluvia v1.76 · rodma.dev
 * API de datos con inicio de sesión.
 *
 * - Usuarios en datos/usuarios.json (contraseñas con password_hash), fuera del repositorio.
 * - Sesión con cookie HttpOnly, Secure y SameSite=Strict; 12 h sin actividad o 30 días con «mantener».
 * - Bloqueo de 15 min tras 5 intentos fallidos por dirección IP.
 * - Toda escritura exige sesión y la cabecera X-Pluvia (protección contra envíos desde otros sitios).
 * - El primer usuario se crea con un código de activación de un solo uso (aquí solo su huella SHA-256).
 * - Alertas oficiales del SMN (feed CAP, CC BY 4.0) filtradas por las coordenadas de los campos.
 */
declare(strict_types=1);

const CARPETA = __DIR__ . '/datos';
const ARCHIVO = CARPETA . '/pluvia.json';
const USUARIOS = CARPETA . '/usuarios.json';
const INTENTOS = CARPETA . '/intentos.json';
const MAX_BYTES = 12 * 1024 * 1024;
const CODIGO_INICIAL_SHA256 = '4ffacdc9ce3ef836d9245a1e92f7d6a25fafc89fd4f9eef9c9256d0ca8cdd8c8';
const INACTIVIDAD = 12 * 3600;
const RECORDAR = 30 * 86400;

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');

function salir(int $codigo, array $datos): void {
    http_response_code($codigo);
    echo json_encode($datos, JSON_UNESCAPED_UNICODE);
    exit;
}

if (!is_dir(CARPETA) && !mkdir(CARPETA, 0750, true)) salir(500, ['error' => 'No se pudo crear la carpeta de datos']);
if (!file_exists(CARPETA . '/.htaccess')) {
    file_put_contents(CARPETA . '/.htaccess', "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\n");
}
// la clave de acceso de la versión anterior queda sin efecto
if (file_exists(CARPETA . '/clave.json')) @unlink(CARPETA . '/clave.json');

function json_archivo(string $f, $defecto) {
    if (!file_exists($f)) return $defecto;
    $j = json_decode((string)file_get_contents($f), true);
    return is_array($j) ? $j : $defecto;
}
function guardar_json(string $f, array $d): void {
    $tmp = $f . '.tmp';
    file_put_contents($tmp, json_encode($d, JSON_UNESCAPED_UNICODE), LOCK_EX);
    rename($tmp, $f);
    @chmod($f, 0640);
}
function cuerpo(): array {
    $raw = file_get_contents('php://input');
    if ($raw === false || strlen($raw) > MAX_BYTES) salir(413, ['error' => 'Datos demasiado grandes']);
    $j = json_decode($raw, true);
    return is_array($j) ? $j : [];
}
function https(): bool {
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
}

/* ---------- sesión ---------- */
function iniciar_sesion(): void {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    $dir = CARPETA . '/sesiones';
    if (!is_dir($dir)) mkdir($dir, 0700, true);
    session_save_path($dir);
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.gc_maxlifetime', (string)RECORDAR);
    session_name('pluvia_sid');
    session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'secure' => https(), 'httponly' => true, 'samesite' => 'Strict']);
    session_start();
}
function usuario_actual(): ?string {
    if (empty($_COOKIE['pluvia_sid'])) return null;
    iniciar_sesion();
    $u = $_SESSION['usuario'] ?? null;
    $exp = (int)($_SESSION['exp'] ?? 0);
    if (!$u || $exp < time() || rol_de((string)$u) === null) { cerrar_sesion(); return null; }
    if (empty($_SESSION['recordar'])) $_SESSION['exp'] = time() + INACTIVIDAD;
    return (string)$u;
}
function cerrar_sesion(): void {
    if (session_status() !== PHP_SESSION_ACTIVE) iniciar_sesion();
    $_SESSION = [];
    setcookie('pluvia_sid', '', ['expires' => time() - 3600, 'path' => '/', 'secure' => https(), 'httponly' => true, 'samesite' => 'Strict']);
    session_destroy();
}
function abrir_sesion(string $usuario, bool $recordar): void {
    iniciar_sesion();
    session_regenerate_id(true);
    $_SESSION = ['usuario' => $usuario, 'recordar' => $recordar, 'exp' => time() + ($recordar ? RECORDAR : INACTIVIDAD), 'desde' => time()];
    if ($recordar) setcookie(session_name(), session_id(), ['expires' => time() + RECORDAR, 'path' => '/', 'secure' => https(), 'httponly' => true, 'samesite' => 'Strict']);
}

/* ---------- intentos fallidos ---------- */
function clave_ip(): string { return hash('sha256', ($_SERVER['REMOTE_ADDR'] ?? '') . '|pluvia'); }
function bloqueado(): int {
    $t = json_archivo(INTENTOS, []);
    $r = $t[clave_ip()] ?? null;
    return ($r && ($r['bloq'] ?? 0) > time()) ? (int)$r['bloq'] - time() : 0;
}
function fallo(): void {
    $t = json_archivo(INTENTOS, []);
    foreach ($t as $k => $r) if (($r['t'] ?? 0) < time() - 86400) unset($t[$k]);
    $k = clave_ip();
    $r = $t[$k] ?? ['n' => 0, 't' => time(), 'bloq' => 0];
    if ($r['t'] < time() - 900) $r = ['n' => 0, 't' => time(), 'bloq' => 0];
    $r['n']++;
    if ($r['n'] >= 5) { $r['bloq'] = time() + 900; $r['n'] = 0; $r['t'] = time(); }
    $t[$k] = $r;
    guardar_json(INTENTOS, $t);
}
function exito(): void { $t = json_archivo(INTENTOS, []); unset($t[clave_ip()]); guardar_json(INTENTOS, $t); }

/* ---------- usuarios ---------- */
function usuarios(): array { return json_archivo(USUARIOS, ['usuarios' => []])['usuarios'] ?? []; }
function hash_clave(string $c): string { return defined('PASSWORD_ARGON2ID') ? password_hash($c, PASSWORD_ARGON2ID) : password_hash($c, PASSWORD_DEFAULT); }
function rol_de(string $u): ?string { foreach (usuarios() as $x) if ($x['u'] === $u) return (string)($x['rol'] ?? 'operario'); return null; }
function nombre_ok(string $u): bool { return (bool)preg_match('/^[a-z0-9._-]{3,32}$/', $u); }

$accion = $_GET['accion'] ?? '';
$metodo = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($metodo === 'POST' && ($_SERVER['HTTP_X_PLUVIA'] ?? '') !== '1') salir(403, ['error' => 'Solicitud no permitida']);

if ($accion === 'sesion') {
    $u = usuario_actual();
    $r = $u ? rol_de($u) : null;
    salir(200, ['logueado' => $u !== null, 'usuario' => $u, 'rol' => $r, 'recordar' => $u ? !empty($_SESSION['recordar']) : null, 'sinUsuarios' => !usuarios()]);
}

if ($accion === 'login' && $metodo === 'POST') {
    $espera = bloqueado();
    if ($espera) salir(429, ['error' => 'bloqueado', 'espera' => $espera]);
    $j = cuerpo();
    $u = strtolower(trim((string)($j['usuario'] ?? '')));
    $c = (string)($j['clave'] ?? '');
    $reg = null;
    foreach (usuarios() as $x) if (hash_equals((string)$x['u'], $u)) $reg = $x;
    // se verifica igual con un hash ficticio para no revelar qué usuarios existen
    $ok = password_verify($c, $reg['h'] ?? '$2y$10$uoJzo81iq2xG/d8KAz5zbesplaia9YjuDHEy5zmX13j9OshYxrkcu');
    if (!$reg || !$ok) { usleep(600000); fallo(); salir(401, ['error' => 'credenciales', 'espera' => bloqueado()]); }
    exito();
    abrir_sesion($u, !empty($j['recordar']));
    salir(200, ['ok' => true, 'usuario' => $u, 'rol' => rol_de($u), 'recordar' => !empty($j['recordar'])]);
}

if ($accion === 'inicial' && $metodo === 'POST') {
    if (usuarios()) salir(409, ['error' => 'Ya existe un usuario']);
    $espera = bloqueado();
    if ($espera) salir(429, ['error' => 'bloqueado', 'espera' => $espera]);
    $j = cuerpo();
    $codigo = strtoupper(trim((string)($j['codigo'] ?? '')));
    if (!hash_equals(CODIGO_INICIAL_SHA256, hash('sha256', $codigo))) { usleep(600000); fallo(); salir(401, ['error' => 'codigo']); }
    $u = strtolower(trim((string)($j['usuario'] ?? '')));
    $c = (string)($j['clave'] ?? '');
    if (!nombre_ok($u)) salir(400, ['error' => 'El usuario debe tener de 3 a 32 letras, números, puntos o guiones']);
    if (mb_strlen($c) < 8 || mb_strlen($c) > 128) salir(400, ['error' => 'La contraseña debe tener al menos 8 caracteres']);
    guardar_json(USUARIOS, ['usuarios' => [['u' => $u, 'h' => hash_clave($c), 'rol' => 'admin', 'creado' => date('c')]]]);
    exito();
    abrir_sesion($u, !empty($j['recordar']));
    salir(200, ['ok' => true, 'usuario' => $u, 'rol' => 'admin', 'recordar' => !empty($j['recordar'])]);
}

/* ---------- alertas oficiales del SMN (feed CAP 1.2, licencia CC BY 4.0) ---------- */
const SMN_FEEDS = ['https://ssl.smn.gob.ar/CAP/AR.php', 'https://ssl.smn.gob.ar/feeds/CAP/avisocortoplazo/rss_acpCAP.xml'];
const CAP_NS = 'urn:oasis:names:tc:emergency:cap:1.2';
const CAP_DIR = CARPETA . '/cap';

function smn_feeds(): array {
    $e = getenv('PLUVIA_SMN_FEEDS');
    return $e ? array_values(array_filter(array_map('trim', explode(',', $e)))) : SMN_FEEDS;
}
function traer(string $url, int $limite = 2000000, int $espera = 8): ?string {
    $ua = 'Pluvia/1.76 (clima y registro de lluvias; +https://pluvia.acopia.app)';
    if (function_exists('curl_init')) {
        $c = curl_init($url);
        curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => false, CURLOPT_TIMEOUT => $espera, CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_USERAGENT => $ua, CURLOPT_HTTPHEADER => ['Accept: application/json, application/xml, text/xml'], CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP]);
        $b = curl_exec($c); $cod = (int)curl_getinfo($c, CURLINFO_RESPONSE_CODE); curl_close($c);
        return ($b !== false && $cod === 200 && strlen((string)$b) <= $limite) ? (string)$b : null;
    }
    $ctx = stream_context_create(['http' => ['timeout' => $espera, 'user_agent' => $ua, 'follow_location' => 0, 'ignore_errors' => true]]);
    $b = @file_get_contents($url, false, $ctx, 0, $limite + 1);
    $cod = isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m) ? (int)$m[1] : 0;
    return ($b !== false && $cod === 200 && strlen($b) <= $limite) ? $b : null;
}
function xml_seguro(string $t): ?SimpleXMLElement {
    if (stripos($t, '<!DOCTYPE') !== false || stripos($t, '<!ENTITY') !== false) return null;
    $prev = libxml_use_internal_errors(true);
    $x = simplexml_load_string($t, 'SimpleXMLElement', LIBXML_NONET | LIBXML_NOCDATA);
    libxml_clear_errors(); libxml_use_internal_errors($prev);
    return $x === false ? null : $x;
}
function mismo_origen(string $a, string $b): bool {
    $pa = parse_url($a); $pb = parse_url($b);
    return ($pa['scheme'] ?? '') === ($pb['scheme'] ?? '') && ($pa['host'] ?? '') === ($pb['host'] ?? '') && ($pa['port'] ?? null) === ($pb['port'] ?? null);
}
/* nivel de alerta: parámetro de color si lo trae; si no, la severidad CAP */
function nivel_cap(SimpleXMLElement $info): string {
    foreach ($info->parameter as $p) {
        $n = strtolower((string)$p->valueName); $v = strtolower((string)$p->value);
        if (strpos($n, 'awareness') !== false || strpos($n, 'color') !== false || strpos($n, 'nivel') !== false) {
            foreach (['rojo' => ['red', 'rojo'], 'naranja' => ['orange', 'naranja'], 'amarillo' => ['yellow', 'amarillo']] as $k => $ps)
                foreach ($ps as $q) if (strpos($v, $q) !== false) return $k;
        }
    }
    $sev = (string)$info->severity;
    return ['Extreme' => 'rojo', 'Severe' => 'naranja', 'Moderate' => 'amarillo'][$sev] ?? 'info';
}
function leer_cap(string $t, string $url, string $tipo): array {
    $x = xml_seguro($t); if ($x === null) return [];
    $a = $x->getName() === 'alert' && count($x->children(CAP_NS)) ? $x->children(CAP_NS) : $x->children();
    if ((string)$a->status !== 'Actual' || (string)$a->msgType === 'Cancel') return [];
    $out = [];
    foreach ($a->info as $info) {
        $areas = [];
        foreach ($info->area as $ar) {
            $polis = [];
            foreach ($ar->polygon as $pg) {
                $pts = [];
                foreach (preg_split('/\s+/', trim((string)$pg)) as $par) {
                    $c = explode(',', $par);
                    if (count($c) >= 2 && is_numeric($c[0]) && is_numeric($c[1])) $pts[] = [(float)$c[0], (float)$c[1]];
                }
                if (count($pts) >= 3) $polis[] = $pts;
            }
            $areas[] = ['desc' => (string)$ar->areaDesc, 'polis' => $polis];
        }
        $out[] = [
            'id' => (string)$a->identifier ?: md5($url), 'tipo' => $tipo, 'evento' => (string)$info->event,
            'nivel' => nivel_cap($info), 'severidad' => (string)$info->severity, 'urgencia' => (string)$info->urgency,
            'titular' => (string)$info->headline, 'descripcion' => mb_substr((string)$info->description, 0, 1200),
            'instruccion' => mb_substr((string)$info->instruction, 0, 800), 'web' => (string)$info->web,
            'emitida' => (string)$a->sent, 'desde' => (string)($info->onset ?: $info->effective ?: $a->sent), 'hasta' => (string)$info->expires,
            'areas' => $areas, 'fuente' => $url,
        ];
    }
    return $out;
}
function dentro_poli(float $lat, float $lng, array $p): bool {
    $c = false; $n = count($p);
    for ($i = 0, $j = $n - 1; $i < $n; $j = $i++) {
        [$yi, $xi] = $p[$i]; [$yj, $xj] = $p[$j];
        if ((($yi > $lat) !== ($yj > $lat)) && ($lng < ($xj - $xi) * ($lat - $yi) / (($yj - $yi) ?: 1e-12) + $xi)) $c = !$c;
    }
    return $c;
}
/* lee los feeds (cada 10 min) y los documentos CAP nuevos; respeta el límite del SMN de 200 pedidos cada 10 min */
function alertas_smn(): array {
    if (!is_dir(CAP_DIR)) @mkdir(CAP_DIR, 0750, true);
    $fp = fopen(CAP_DIR . '/.lock', 'c'); if ($fp) flock($fp, LOCK_EX);
    $todas = []; $ok = true; $pedidos = 0;
    foreach (smn_feeds() as $feed) {
        $tipo = stripos($feed, 'avisocorto') !== false || stripos($feed, 'acp') !== false ? 'acp' : 'alerta';
        $cache = CAP_DIR . '/rss-' . md5($feed) . '.xml';
        $rss = (file_exists($cache) && filemtime($cache) > time() - 600) ? (string)file_get_contents($cache) : null;
        if ($rss === null) {
            $rss = traer($feed); $pedidos++;
            if ($rss !== null) file_put_contents($cache, $rss, LOCK_EX);
            elseif (file_exists($cache) && filemtime($cache) > time() - 3600) $rss = (string)file_get_contents($cache);
            else { $ok = false; continue; }
        }
        $x = xml_seguro($rss); if ($x === null || !isset($x->channel)) { $ok = false; continue; }
        foreach ($x->channel->item as $it) {
            $link = trim((string)($it->link ?: $it->guid));
            if ($link === '' || !mismo_origen($link, $feed)) continue;
            $doc = CAP_DIR . '/cap-' . md5($link) . '.json';
            if (file_exists($doc)) { $j = json_decode((string)file_get_contents($doc), true); if (is_array($j)) { $todas = array_merge($todas, $j); continue; } }
            if ($pedidos >= 150) { $ok = false; continue; }
            $t = traer($link, 1500000); $pedidos++;
            if ($t === null) { $ok = false; continue; }
            $j = leer_cap($t, $link, $tipo);
            file_put_contents($doc, json_encode($j, JSON_UNESCAPED_UNICODE), LOCK_EX);
            $todas = array_merge($todas, $j);
        }
    }
    foreach (glob(CAP_DIR . '/cap-*.json') ?: [] as $f) if (filemtime($f) < time() - 3 * 86400) @unlink($f);
    if ($fp) { flock($fp, LOCK_UN); fclose($fp); }
    $ahora = time();
    $todas = array_values(array_filter($todas, fn($a) => !$a['hasta'] || strtotime($a['hasta']) === false || strtotime($a['hasta']) > $ahora));
    return [$todas, $ok];
}

/* ---------- datos públicos para la página de inicio (sin sesión, con caché compartida) ---------- */
const PUB_DIR = CARPETA . '/publico';
function cache_pub(string $nombre, int $seg, callable $gen): array {
    if (!is_dir(PUB_DIR)) @mkdir(PUB_DIR, 0750, true);
    $f = PUB_DIR . '/' . $nombre . '.json';
    if (file_exists($f) && filemtime($f) > time() - $seg) { $j = json_decode((string)file_get_contents($f), true); if (is_array($j)) return $j; }
    $fp = fopen($f . '.lock', 'c'); if ($fp) flock($fp, LOCK_EX);
    clearstatcache(true, $f);
    if (file_exists($f) && filemtime($f) > time() - $seg) { $j = json_decode((string)file_get_contents($f), true); if ($fp) { flock($fp, LOCK_UN); fclose($fp); } if (is_array($j)) return $j; }
    $j = $gen();
    if ($j !== null) file_put_contents($f, json_encode($j, JSON_UNESCAPED_UNICODE), LOCK_EX);
    elseif (file_exists($f)) $j = json_decode((string)file_get_contents($f), true);
    if ($fp) { flock($fp, LOCK_UN); fclose($fp); }
    return is_array($j) ? $j : [];
}
function publico_salir(array $d, int $max): void {
    header('Cache-Control: public, max-age=' . $max);
    salir(200, $d);
}
/* polígono simplificado sin deformarlo (Douglas-Peucker, tolerancia ~300 m): los bordes coinciden con los del mapa */
function dp(array $p, float $tol): array {
    $n = count($p); if ($n < 3) return $p;
    $a = $p[0]; $b = $p[$n - 1]; $dmax = 0; $k = 0;
    $dx = $b[1] - $a[1]; $dy = $b[0] - $a[0]; $l = hypot($dx, $dy);
    for ($i = 1; $i < $n - 1; $i++) {
        $d = $l > 0 ? abs($dy * $p[$i][1] - $dx * $p[$i][0] + $b[1] * $a[0] - $b[0] * $a[1]) / $l : hypot($p[$i][1] - $a[1], $p[$i][0] - $a[0]);
        if ($d > $dmax) { $dmax = $d; $k = $i; }
    }
    if ($dmax <= $tol) return [$a, $b];
    $iz = dp(array_slice($p, 0, $k + 1), $tol); $de = dp(array_slice($p, $k), $tol);
    return array_merge(array_slice($iz, 0, -1), $de);
}
function poli_corto(array $p): array {
    if (count($p) <= 40) return $p;
    $o = dp($p, 0.003);
    return count($o) >= 4 ? $o : $p;
}
if ($accion === 'alertasPublicas' && $metodo === 'GET') {
    $d = cache_pub('alertas2', 600, function () {
        [$todas, $ok] = alertas_smn();
        if (!$ok && !$todas) return null;
        return ['hora' => date('c'), 'alertas' => array_map(function ($a) {
            $a['areas'] = array_map(fn($ar) => ['desc' => $ar['desc'], 'polis' => array_map('poli_corto', $ar['polis'])], $a['areas']);
            unset($a['fuente']); return $a;
        }, $todas)];
    });
    publico_salir($d + ['alertas' => []], 300);
}
/* ---------- observaciones de aeropuertos (METAR) ----------
   AviationWeather.gov (NOAA), dominio público, sin clave, hasta 100 pedidos por minuto: acá se pide
   uno cada 10 minutos para todo el país y se comparte entre todos los visitantes. */
function url_metar(): string { return getenv('PLUVIA_METAR') ?: 'https://aviationweather.gov/api/data/metar'; }
function fenomeno(string $raw): string {
    // fenómeno presente del METAR: TS tormenta, RA lluvia, DZ llovizna, SN nieve, GR granizo, FG niebla, BR neblina
    foreach (preg_split('/\s+/', trim($raw)) as $i => $t) {
        if ($i < 2) continue;
        if (preg_match('/^(\+|-|VC)?(TS|SH|FZ)?((RA|DZ|SN|GR|GS|PL|SG)+|FG|BR|HZ|DU|FU)$/', $t) || preg_match('/^(\+|-|VC)?TS$/', $t)) return $t;
    }
    return '';
}
function observaciones(): array {
    return cache_pub('metar', 600, function () {
        $q = http_build_query(['bbox' => '-56,-74,-21,-53', 'format' => 'json', 'hours' => 2]);
        $t = traer(url_metar() . '?' . $q, 3000000, 12);
        $j = $t ? json_decode($t, true) : null;
        if (!is_array($j)) return null;
        $vistos = []; $out = [];
        foreach ($j as $o) {
            $id = (string)($o['icaoId'] ?? '');
            if (!preg_match('/^SA[A-Z]{2}$/', $id) || isset($vistos[$id])) continue;   // SAxx: aeropuertos argentinos
            if (!isset($o['lat'], $o['lon'])) continue;
            $vistos[$id] = 1;
            $kt = fn($v) => is_numeric($v) ? round($v * 1.852) : null;
            $raw = (string)($o['rawOb'] ?? '');
            $wx = trim((string)($o['wxString'] ?? '')) ?: fenomeno(preg_replace('/\sRMK.*$/', '', $raw));
            $nom = trim(preg_replace('/\s*,\s*AR$/', '', (string)($o['name'] ?? $id)));
            $out[] = ['id' => $id, 'nom' => mb_substr($nom, 0, 60), 'lat' => round((float)$o['lat'], 3), 'lng' => round((float)$o['lon'], 3),
                't' => is_numeric($o['temp'] ?? null) ? (float)$o['temp'] : null, 'td' => is_numeric($o['dewp'] ?? null) ? (float)$o['dewp'] : null,
                'dir' => is_numeric($o['wdir'] ?? null) ? (int)$o['wdir'] : null, 'v' => $kt($o['wspd'] ?? null), 'r' => $kt($o['wgst'] ?? null),
                'wx' => mb_substr($wx, 0, 12), 'hora' => is_numeric($o['obsTime'] ?? null) ? (int)$o['obsTime'] : (strtotime((string)($o['reportTime'] ?? '')) ?: null)];
        }
        return $out ? ['hora' => date('c'), 'estaciones' => $out] : null;
    });
}
if ($accion === 'observaciones' && $metodo === 'GET') publico_salir(observaciones() + ['estaciones' => []], 300);

/* ---------- satélite infrarrojo (canal 13 de GOES-East) para la página de inicio ----------
   El servidor arma la imagen de toda la región (Argentina y vecinos) en la proyección del mapa y la guarda:
   el navegador la pide al mismo sitio, así no depende de permisos de otros dominios.
   Fuente 1: NOAA NESDIS (servicio de imágenes de las últimas 24 h). Fuente 2: NASA GIBS (WMS). */
const SAT_DIR = CARPETA . '/publico/sat';
const SAT_LNG = [-82, -30];
const SAT_LAT = [-60, -10];
const SAT_ANCHO = 1100;
function merc_x(float $lng): float { return $lng * 20037508.34 / 180; }
function merc_y(float $lat): float { return log(tan((90 + $lat) * M_PI / 360)) * 20037508.34 / M_PI; }
function sat_bbox(): array { return [merc_x(SAT_LNG[0]), merc_y(SAT_LAT[0]), merc_x(SAT_LNG[1]), merc_y(SAT_LAT[1])]; }
function sat_alto(): int { $b = sat_bbox(); return (int)round(SAT_ANCHO * ($b[3] - $b[1]) / ($b[2] - $b[0])); }
/* contexto: el resto del disco que ve GOES-East (de -140° a +10°), en menor resolución, para que el mapa no termine en un borde */
const CTX_LNG = [-140, 10];
const CTX_LAT = [-72, 12];
const CTX_ANCHO = 2000;
function ctx_bbox(): array { return [merc_x(CTX_LNG[0]), merc_y(CTX_LAT[0]), merc_x(CTX_LNG[1]), merc_y(CTX_LAT[1])]; }
function ctx_alto(): int { $b = ctx_bbox(); return (int)round(CTX_ANCHO * ($b[3] - $b[1]) / ($b[2] - $b[0])); }
function url_noaa(): string { return getenv('PLUVIA_SAT_NOAA') ?: 'https://satellitemaps.nesdis.noaa.gov/arcgis/rest/services/ABI13_Last_24hr/ImageServer'; }
function url_gibs_wms(): string { return getenv('PLUVIA_SAT_GIBS') ?: 'https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi'; }
/* pide una URL y devuelve código, tipo y cuerpo (para diagnosticar las fuentes) */
function pedir(string $url, int $espera = 20): array {
    $ua = 'Pluvia/1.76 (clima; +https://pluvia.acopia.app)';
    if (function_exists('curl_init')) {
        $c = curl_init($url);
        curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 2, CURLOPT_TIMEOUT => $espera, CURLOPT_CONNECTTIMEOUT => 6, CURLOPT_USERAGENT => $ua, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP]);
        $b = curl_exec($c); $cod = (int)curl_getinfo($c, CURLINFO_RESPONSE_CODE); $tipo = (string)curl_getinfo($c, CURLINFO_CONTENT_TYPE); $err = curl_error($c); curl_close($c);
        return ['cod' => $cod, 'tipo' => $tipo, 'cuerpo' => $b === false ? '' : (string)$b, 'error' => $err];
    }
    $ctx = stream_context_create(['http' => ['timeout' => $espera, 'user_agent' => $ua, 'ignore_errors' => true]]);
    $b = @file_get_contents($url, false, $ctx, 0, 8000000);
    $cod = 0; $tipo = '';
    foreach ($http_response_header ?? [] as $h) { if (preg_match('#^HTTP/\S+\s(\d{3})#', $h, $m)) $cod = (int)$m[1]; if (stripos($h, 'content-type:') === 0) $tipo = trim(substr($h, 13)); }
    return ['cod' => $cod, 'tipo' => $tipo, 'cuerpo' => $b === false ? '' : $b, 'error' => $b === false ? 'sin respuesta' : ''];
}
function es_imagen(array $r, int $min = 8000): bool { return $r['cod'] === 200 && stripos($r['tipo'], 'image/') === 0 && strlen($r['cuerpo']) > $min; }
function noaa_img(int $ms, ?array $b = null, int $w = 0, int $h = 0, string $fmt = 'jpg', int $oid = 0): string {
    $b = $b ?? sat_bbox(); $w = $w ?: SAT_ANCHO; $h = $h ?: sat_alto();
    $p = ['bbox' => implode(',', array_map(fn($v) => round($v), $b)), 'bboxSR' => 102100, 'imageSR' => 102100,
        'size' => $w . ',' . $h, 'format' => $fmt, 'compressionQuality' => 88, 'interpolation' => 'RSP_BilinearInterpolation', 'f' => 'image'];
    // con el número de imagen se pide exactamente esa (no una mezcla por horario); si no, por hora
    if ($oid) $p['mosaicRule'] = json_encode(['mosaicMethod' => 'esriMosaicLockRaster', 'lockRasterIds' => [$oid]]); else $p['time'] = $ms;
    return url_noaa() . '/exportImage?' . http_build_query($p);
}
/* imágenes que NOAA realmente tiene publicadas (número y hora de inicio), de la más nueva a la más vieja */
function noaa_recientes(int $n): array {
    $r = pedir(url_noaa() . '/query?' . http_build_query(['where' => '1=1', 'outFields' => 'objectid,start_time', 'returnGeometry' => 'false',
        'orderByFields' => 'objectid DESC', 'resultRecordCount' => 40, 'f' => 'json']), 15);
    $j = $r['cod'] === 200 ? json_decode($r['cuerpo'], true) : null;
    $o = [];
    foreach ($j['features'] ?? [] as $f) { $a = $f['attributes'] ?? []; $t = (int)($a['start_time'] ?? 0); $id = (int)($a['objectid'] ?? 0); if ($t && $id) $o[$t] = $id; }
    krsort($o);
    return array_slice($o, 0, $n, true);
}
function gibs_img(int $ms, ?array $b = null, int $w = 0, int $h = 0, string $fmt = 'jpg'): string {
    $b = $b ?? sat_bbox(); $w = $w ?: SAT_ANCHO; $h = $h ?: sat_alto();
    return url_gibs_wms() . '?' . http_build_query(['SERVICE' => 'WMS', 'REQUEST' => 'GetMap', 'VERSION' => '1.3.0', 'LAYERS' => 'GOES-East_ABI_Band13_Clean_Infrared', 'STYLES' => '',
        'CRS' => 'EPSG:3857', 'BBOX' => implode(',', array_map(fn($v) => round($v), $b)), 'WIDTH' => $w, 'HEIGHT' => $h, 'FORMAT' => $fmt === 'jpg' ? 'image/jpeg' : 'image/png', 'TRANSPARENT' => $fmt === 'jpg' ? 'FALSE' : 'TRUE',
        'TIME' => gmdate('Y-m-d\TH:i:s\Z', intdiv($ms, 1000))]);
}
/* guarda una imagen en la carpeta del satélite y borra las de más de 6 horas */
function sat_guardar(string $f, string $img): void {
    if (!is_dir(SAT_DIR)) @mkdir(SAT_DIR, 0750, true);
    file_put_contents($f, $img, LOCK_EX);
    if (mt_rand(1, 40) === 1) foreach (glob(SAT_DIR . '/*.{png,jpg}', GLOB_BRACE) ?: [] as $x) if (filemtime($x) < time() - 6 * 3600) @unlink($x);
}
/* lista de imágenes disponibles: la última y una cada 10 min hacia atrás (7 imágenes, una cada 10 min: la última hora) */
function sat_lista(): array {
    return cache_pub('sat-lista10', 300, function () {
        $diez = 600000; $diag = []; $t0 = microtime(true); @set_time_limit(60);
        $resta = fn() => (int)max(3, 40 - (microtime(true) - $t0));
        // NOAA: se piden las 7 imágenes más nuevas que realmente están publicadas (sin huecos en la secuencia)
        $rec = noaa_recientes(7);
        $diag[] = 'noaa publicadas: ' . count($rec) . ($rec ? ' última ' . gmdate('H:i', intdiv(array_key_first($rec), 1000)) : '');
        if (count($rec) >= 2 && array_key_first($rec) > (time() - 6 * 3600) * 1000) {
            $fin = array_key_first($rec);
            $img = pedir(noaa_img($fin, null, 0, 0, 'jpg', $rec[$fin]), min(15, $resta()));
            $diag[] = 'noaa imagen: ' . $img['cod'] . ' ' . $img['tipo'] . ' ' . strlen($img['cuerpo']);
            if (es_imagen($img)) {
                sat_guardar(SAT_DIR . "/noaa-r5-$fin.jpg", $img['cuerpo']);
                $ts = array_reverse(array_keys($rec));
                return ['fuente' => 'noaa', 'cuadros' => $ts, 'oid' => array_map(fn($t) => $rec[$t], array_combine($ts, $ts)), 'diag' => $diag];
            }
        }
        // NASA GIBS: se busca la última hora publicada, de a 10 min
        $base = intdiv((time() - 20 * 60) * 1000, $diez) * $diez;
        for ($k = 0; $k < 12 && microtime(true) - $t0 < 36; $k++) {
            $t = $base - $k * $diez;
            $img = pedir(gibs_img($t), min(8, $resta()));
            if ($k < 3 || es_imagen($img)) $diag[] = 'gibs ' . gmdate('H:i', intdiv($t, 1000)) . ': ' . $img['cod'] . ' ' . $img['tipo'] . ' ' . strlen($img['cuerpo']);
            if (es_imagen($img)) {
                sat_guardar(SAT_DIR . "/gibs-r4-$t.jpg", $img['cuerpo']);
                return ['fuente' => 'gibs', 'cuadros' => array_map(fn($k) => $t - $k * $diez, range(6, 0)), 'diag' => $diag];
            }
        }
        return ['fuente' => null, 'cuadros' => [], 'diag' => $diag, 'hora' => date('c')];
    });
}
/* descarga en el servidor las imágenes de la secuencia que todavía no están guardadas (principal y costados) */
function sat_precargar(array $l, int $hasta): void {
    if (empty($l['fuente'])) return;
    foreach (array_reverse($l['cuadros'] ?? []) as $t) foreach ([false, true] as $ctx) {
        if (time() > $hasta) return;
        $f = SAT_DIR . '/' . $l['fuente'] . ($ctx ? '-ctx' : '') . "-r5-$t.jpg";
        if (file_exists($f)) continue;
        $oid = (int)($l['oid'][$t] ?? 0); $b = $ctx ? ctx_bbox() : null; $w = $ctx ? CTX_ANCHO : 0; $h = $ctx ? ctx_alto() : 0;
        $img = pedir($l['fuente'] === 'noaa' ? noaa_img($t, $b, $w, $h, 'jpg', $oid) : gibs_img($t, $b, $w, $h, 'jpg'), 40);
        if (es_imagen($img)) sat_guardar($f, $img['cuerpo']);
    }
}
if ($accion === 'satLista' && $metodo === 'GET') {
    // se responde enseguida con la última lista guardada (hasta 40 min); si ya pasaron 5 min, se actualiza
    // después de responder, junto con las imágenes nuevas: la persona no espera a NOAA
    $fl = PUB_DIR . '/sat-lista10.json';
    $vieja = file_exists($fl) && filemtime($fl) > time() - 2400 ? json_decode((string)file_get_contents($fl), true) : null;
    $resp = fn($l) => ['fuente' => $l['fuente'] ?? null, 'cuadros' => $l['cuadros'] ?? [], 'lng' => SAT_LNG, 'lat' => SAT_LAT, 'ctx' => ['lng' => CTX_LNG, 'lat' => CTX_LAT], 'diag' => $l['diag'] ?? []];
    if (is_array($vieja) && !empty($vieja['cuadros'])) {
        header('Cache-Control: public, max-age=60');
        $cuerpo = json_encode($resp($vieja), JSON_UNESCAPED_UNICODE);
        header('Content-Length: ' . strlen($cuerpo));
        echo $cuerpo;
        if (filemtime($fl) > time() - 300) exit;
        ignore_user_abort(true); @set_time_limit(180);
        if (function_exists('fastcgi_finish_request')) fastcgi_finish_request(); elseif (function_exists('litespeed_finish_request')) litespeed_finish_request(); else { @ob_flush(); flush(); }
        $l = sat_lista(); sat_precargar($l, time() + 150); exit;
    }
    $l = sat_lista();
    header('Cache-Control: public, max-age=60');
    $cuerpo = json_encode($resp($l), JSON_UNESCAPED_UNICODE);
    header('Content-Length: ' . strlen($cuerpo)); echo $cuerpo;
    ignore_user_abort(true); @set_time_limit(180);
    if (function_exists('fastcgi_finish_request')) fastcgi_finish_request(); elseif (function_exists('litespeed_finish_request')) litespeed_finish_request(); else { @ob_flush(); flush(); }
    sat_precargar($l, time() + 150); exit;
}
/* teselas de detalle (zoom 6 y 7, la resolución real del canal 13 es de 2 km) para ver una provincia con nitidez */
if ($accion === 'satTesela' && $metodo === 'GET') {
    $l = sat_lista(); $t = (int)($_GET['t'] ?? 0); $z = (int)($_GET['z'] ?? 0); $x = (int)($_GET['x'] ?? -1); $y = (int)($_GET['y'] ?? -1);
    if (!in_array($t, $l['cuadros'] ?? [], true) || empty($l['fuente']) || $z < 6 || $z > 7) salir(404, ['error' => 'Tesela no disponible']);
    $m = 20037508.34; $lado = 2 * $m / (1 << $z);
    $b = [-$m + $x * $lado, $m - ($y + 1) * $lado, -$m + ($x + 1) * $lado, $m - $y * $lado]; $r = sat_bbox();
    if ($b[2] <= $r[0] || $b[0] >= $r[2] || $b[3] <= $r[1] || $b[1] >= $r[3]) salir(404, ['error' => 'Fuera de la región']);
    $f = SAT_DIR . '/' . $l['fuente'] . "-r5-$t-$z-$x-$y.jpg";
    if (!file_exists($f)) {
        $img = pedir($l['fuente'] === 'noaa' ? noaa_img($t, $b, 256, 256, 'jpg', (int)($l['oid'][$t] ?? 0)) : gibs_img($t, $b, 256, 256), 15);
        if (!es_imagen($img, 300)) salir(502, ['error' => 'La fuente no entregó la tesela']);
        sat_guardar($f, $img['cuerpo']);
    }
    header('Content-Type: image/jpeg');
    header('Cache-Control: public, max-age=86400, immutable');
    header('Content-Length: ' . filesize($f));
    readfile($f); exit;
}
if ($accion === 'satImagen' && $metodo === 'GET') {
    @set_time_limit(90);
    $l = sat_lista(); $t = (int)($_GET['t'] ?? 0);
    if (!in_array($t, $l['cuadros'] ?? [], true) || empty($l['fuente'])) salir(404, ['error' => 'Imagen no disponible']);
    $ctx = ($_GET['r'] ?? '') === 'ctx';
    $f = SAT_DIR . '/' . $l['fuente'] . ($ctx ? '-ctx' : '') . "-r5-$t.jpg"; $oid = (int)($l['oid'][$t] ?? 0);
    if (!file_exists($f)) {
        $fp = fopen($f . '.lock', 'c'); if ($fp) flock($fp, LOCK_EX);
        clearstatcache(true, $f);
        if (!file_exists($f)) {
            $b = $ctx ? ctx_bbox() : null; $w = $ctx ? CTX_ANCHO : 0; $h = $ctx ? ctx_alto() : 0;
            $fmt = 'jpg';   // JPG: varias veces más liviano; las zonas sin dato llegan en negro y se vuelven transparentes al colorear
            $img = pedir($l['fuente'] === 'noaa' ? noaa_img($t, $b, $w, $h, $fmt, $oid) : gibs_img($t, $b, $w, $h, $fmt), 60);
            if (es_imagen($img)) sat_guardar($f, $img['cuerpo']);
        }
        if ($fp) { flock($fp, LOCK_UN); fclose($fp); @unlink($f . '.lock'); }
    }
    if (!file_exists($f)) salir(502, ['error' => 'La fuente no entregó la imagen']);
    header('Content-Type: image/jpeg');
    header('Cache-Control: public, max-age=86400, immutable');
    header('Content-Length: ' . filesize($f));
    readfile($f); exit;
}

/* lluvia estimada por satélite (NASA IMERG, cada 30 min): el servidor pide a GIBS la última imagen publicada
   (sin hora = la más reciente) de la región y la guarda 30 minutos */
function imerg_url(): string {
    $b = sat_bbox();
    return url_gibs_wms() . '?' . http_build_query(['SERVICE' => 'WMS', 'REQUEST' => 'GetMap', 'VERSION' => '1.3.0', 'LAYERS' => 'IMERG_Precipitation_Rate', 'STYLES' => '',
        'CRS' => 'EPSG:3857', 'BBOX' => implode(',', array_map(fn($v) => round($v), $b)), 'WIDTH' => 800, 'HEIGHT' => (int)round(800 * ($b[3] - $b[1]) / ($b[2] - $b[0])), 'FORMAT' => 'image/png', 'TRANSPARENT' => 'TRUE']);
}
function imerg_archivo(): ?string {
    $f = SAT_DIR . '/imerg.png';
    if (file_exists($f) && filemtime($f) > time() - 1800) return $f;
    $fp = @fopen($f . '.lock', 'c'); if ($fp) flock($fp, LOCK_EX);
    clearstatcache(true, $f);
    if (!file_exists($f) || filemtime($f) <= time() - 1800) { $r = pedir(imerg_url(), 30); if (es_imagen($r, 300)) sat_guardar($f, $r['cuerpo']); }
    if ($fp) { flock($fp, LOCK_UN); fclose($fp); }
    return file_exists($f) ? $f : null;
}
if ($accion === 'imergInfo' && $metodo === 'GET') { $f = imerg_archivo(); publico_salir(['ok' => (bool)$f, 'v' => $f ? filemtime($f) : 0, 'lng' => SAT_LNG, 'lat' => SAT_LAT], 300); }
if ($accion === 'imerg' && $metodo === 'GET') {
    $f = imerg_archivo(); if (!$f) salir(502, ['error' => 'Sin imagen de lluvia estimada']);
    header('Content-Type: image/png'); header('Cache-Control: public, max-age=1800'); header('Content-Length: ' . filesize($f)); readfile($f); exit;
}

function url_meteo(): string { return getenv('PLUVIA_OPENMETEO') ?: 'https://api.open-meteo.com/v1/forecast'; }
if ($accion === 'climaPais' && $metodo === 'GET') {
    $d = cache_pub('clima-pais2', 1800, function () {
        $pts = json_decode((string)@file_get_contents(__DIR__ . '/geo/puntos.json'), true);
        if (!is_array($pts) || !$pts) return null;
        // también se pronostica sobre cada aeropuerto, para comparar el modelo con lo observado
        foreach (array_slice(observaciones()['estaciones'] ?? [], 0, 70) as $e) $pts[] = ['id' => $e['id'], 'lat' => $e['lat'], 'lng' => $e['lng'], 'prov' => null, 'aero' => 1];
        $q = http_build_query([
            'latitude' => implode(',', array_map(fn($p) => $p['lat'], $pts)),
            'longitude' => implode(',', array_map(fn($p) => $p['lng'], $pts)),
            'current' => 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cape,is_day',
            'hourly' => 'temperature_2m,precipitation,precipitation_probability,weather_code,wind_gusts_10m,wind_direction_10m,wind_speed_10m',
            'daily' => 'weather_code,precipitation_sum,precipitation_probability_max,temperature_2m_max,temperature_2m_min,wind_gusts_10m_max',
            'forecast_days' => 7, 'forecast_hours' => 48, 'timezone' => 'America/Argentina/Buenos_Aires', 'wind_speed_unit' => 'kmh',
        ]);
        $t = traer(url_meteo() . '?' . $q, 12000000, 25);
        $j = $t ? json_decode($t, true) : null;
        if (!is_array($j)) return null;
        if (isset($j['latitude'])) $j = [$j];
        $out = []; $horas = null;
        $r1 = fn($a) => array_map(fn($v) => $v === null ? null : round($v, 1), $a ?? []);
        $r0 = fn($a) => array_map(fn($v) => $v === null ? null : (int)round($v), $a ?? []);
        foreach ($pts as $k => $p) {
            $r = $j[$k] ?? null; if (!$r || !isset($r['current'])) continue;
            $c = $r['current']; $dd = $r['daily'] ?? []; $hh = $r['hourly'] ?? [];
            if ($horas === null && !empty($hh['time'])) $horas = $hh['time'];
            $out[] = ['id' => $p['id'], 'lat' => $p['lat'], 'lng' => $p['lng'], 'prov' => $p['prov'], 'cap' => $p['cap'] ?? null] + (!empty($p['aero']) ? ['aero' => 1] : []) + [
                't' => $c['temperature_2m'] ?? null, 'st' => $c['apparent_temperature'] ?? null, 'h' => $c['relative_humidity_2m'] ?? null, 'pp' => $c['precipitation'] ?? 0,
                'wc' => $c['weather_code'] ?? 0, 'v' => $c['wind_speed_10m'] ?? 0, 'r' => $c['wind_gusts_10m'] ?? 0, 'dir' => $c['wind_direction_10m'] ?? 0,
                'cape' => $c['cape'] ?? 0, 'dia' => $c['is_day'] ?? 1, 'el' => isset($r['elevation']) ? (int)round($r['elevation']) : null,
                'd' => array_map(null, $dd['weather_code'] ?? [], $dd['precipitation_sum'] ?? [], $dd['precipitation_probability_max'] ?? [], $dd['temperature_2m_max'] ?? [], $dd['temperature_2m_min'] ?? [], $dd['wind_gusts_10m_max'] ?? []),
                // por hora, 48 h: temperatura, lluvia, probabilidad, código, ráfagas, dirección y velocidad del viento
                'hs' => [$r1($hh['temperature_2m'] ?? []), $r1($hh['precipitation'] ?? []), $r0($hh['precipitation_probability'] ?? []), $r0($hh['weather_code'] ?? []), $r0($hh['wind_gusts_10m'] ?? []), $r0($hh['wind_direction_10m'] ?? []), $r0($hh['wind_speed_10m'] ?? [])]];
        }
        return $out ? ['hora' => date('c'), 'horas' => $horas, 'puntos' => $out] : null;
    });
    publico_salir($d + ['puntos' => []], 900);
}

/* ---------- desde acá, todo exige sesión ---------- */
$usuario = usuario_actual();
if ($usuario === null) salir(401, ['error' => 'sesion']);

if ($accion === 'salir' && $metodo === 'POST') { cerrar_sesion(); salir(200, ['ok' => true]); }

if ($accion === 'cambiarClave' && $metodo === 'POST') {
    $espera = bloqueado();
    if ($espera) salir(429, ['error' => 'bloqueado', 'espera' => $espera]);
    $j = cuerpo();
    $lista = usuarios();
    foreach ($lista as $i => $x) {
        if ($x['u'] !== $usuario) continue;
        if (!password_verify((string)($j['actual'] ?? ''), $x['h'])) { usleep(600000); fallo(); salir(401, ['error' => 'La contraseña actual no es correcta']); }
        $n = (string)($j['nueva'] ?? '');
        if (mb_strlen($n) < 8 || mb_strlen($n) > 128) salir(400, ['error' => 'La contraseña nueva debe tener al menos 8 caracteres']);
        $lista[$i]['h'] = hash_clave($n); $lista[$i]['cambio'] = date('c');
        guardar_json(USUARIOS, ['usuarios' => $lista]);
        exito();
        session_regenerate_id(true);
        salir(200, ['ok' => true]);
    }
    salir(404, ['error' => 'Usuario inexistente']);
}

/* ---------- perfil propio: nombre, apellido, email, teléfono y usuario ---------- */
function datos_perfil(array $x): array {
    return ['usuario' => $x['u'], 'rol' => $x['rol'] ?? 'operario', 'nombre' => $x['nombre'] ?? '', 'apellido' => $x['apellido'] ?? '',
        'email' => $x['email'] ?? '', 'telefono' => $x['telefono'] ?? '', 'creado' => $x['creado'] ?? null];
}
if ($accion === 'perfil' && $metodo === 'GET') {
    foreach (usuarios() as $x) if ($x['u'] === $usuario) salir(200, datos_perfil($x));
    salir(404, ['error' => 'Usuario inexistente']);
}
if ($accion === 'guardarPerfil' && $metodo === 'POST') {
    $j = cuerpo();
    $txt = fn($k, $max) => trim(preg_replace('/[\x00-\x1F\x7F<>]/u', '', mb_substr((string)($j[$k] ?? ''), 0, $max)));
    $nombre = $txt('nombre', 60); $apellido = $txt('apellido', 60); $email = $txt('email', 120); $tel = $txt('telefono', 30);
    $nuevo = strtolower(trim((string)($j['usuario'] ?? $usuario)));
    if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) salir(400, ['error' => 'El email no es válido', 'campo' => 'email']);
    if ($tel !== '' && !preg_match('/^\+?[0-9 ()\-]{6,25}$/', $tel)) salir(400, ['error' => 'El teléfono solo puede tener números, espacios, guiones y +', 'campo' => 'telefono']);
    if (!nombre_ok($nuevo)) salir(400, ['error' => 'El usuario debe tener de 3 a 32 letras minúsculas, números, puntos o guiones', 'campo' => 'usuario']);
    $lista = usuarios();
    $i = null;
    foreach ($lista as $k => $x) { if ($x['u'] === $usuario) $i = $k; elseif ($x['u'] === $nuevo) salir(409, ['error' => 'Ese usuario ya existe', 'campo' => 'usuario']); }
    if ($i === null) salir(404, ['error' => 'Usuario inexistente']);
    if ($nuevo !== $usuario) {
        $espera = bloqueado();
        if ($espera) salir(429, ['error' => 'bloqueado', 'espera' => $espera]);
        if (!password_verify((string)($j['clave'] ?? ''), $lista[$i]['h'])) { usleep(600000); fallo(); salir(401, ['error' => 'Para cambiar el usuario, escribí tu contraseña actual', 'campo' => 'actual']); }
        exito();
    }
    $lista[$i] = array_merge($lista[$i], ['u' => $nuevo, 'nombre' => $nombre, 'apellido' => $apellido, 'email' => $email, 'telefono' => $tel, 'editado' => date('c')]);
    guardar_json(USUARIOS, ['usuarios' => $lista]);
    if ($nuevo !== $usuario) {
        $_SESSION['usuario'] = $nuevo; session_regenerate_id(true); $usuario = $nuevo;
        if (!empty($_SESSION['recordar'])) setcookie(session_name(), session_id(), ['expires' => time() + RECORDAR, 'path' => '/', 'secure' => https(), 'httponly' => true, 'samesite' => 'Strict']);
    }
    salir(200, ['ok' => true] + datos_perfil($lista[$i]));
}

/* ---------- administración de usuarios (solo administradores) ---------- */
if (in_array($accion, ['usuarios', 'crearUsuario', 'borrarUsuario'], true)) {
    if (rol_de($usuario) !== 'admin') salir(403, ['error' => 'Solo un administrador puede gestionar usuarios']);
    $lista = usuarios();
    if ($accion === 'usuarios' && $metodo === 'GET') {
        salir(200, ['usuarios' => array_map(fn($x) => ['usuario' => $x['u'], 'rol' => $x['rol'] ?? 'operario', 'creado' => $x['creado'] ?? null, 'nombre' => trim(($x['nombre'] ?? '') . ' ' . ($x['apellido'] ?? ''))], $lista)]);
    }
    if ($accion === 'crearUsuario' && $metodo === 'POST') {
        $j = cuerpo();
        $u = strtolower(trim((string)($j['usuario'] ?? '')));
        $c = (string)($j['clave'] ?? '');
        $r = ($j['rol'] ?? '') === 'admin' ? 'admin' : 'operario';
        if (!nombre_ok($u)) salir(400, ['error' => 'El usuario debe tener de 3 a 32 letras minúsculas, números, puntos o guiones']);
        foreach ($lista as $x) if ($x['u'] === $u) salir(409, ['error' => 'Ese usuario ya existe']);
        if (mb_strlen($c) < 8 || mb_strlen($c) > 128) salir(400, ['error' => 'La contraseña debe tener al menos 8 caracteres']);
        if (count($lista) >= 50) salir(400, ['error' => 'Se alcanzó el máximo de usuarios']);
        $lista[] = ['u' => $u, 'h' => hash_clave($c), 'rol' => $r, 'creado' => date('c'), 'por' => $usuario];
        guardar_json(USUARIOS, ['usuarios' => $lista]);
        salir(200, ['ok' => true]);
    }
    if ($accion === 'borrarUsuario' && $metodo === 'POST') {
        $u = strtolower(trim((string)(cuerpo()['usuario'] ?? '')));
        if ($u === $usuario) salir(400, ['error' => 'No podés borrar tu propio usuario']);
        $nueva = array_values(array_filter($lista, fn($x) => $x['u'] !== $u));
        if (count($nueva) === count($lista)) salir(404, ['error' => 'Usuario inexistente']);
        guardar_json(USUARIOS, ['usuarios' => $nueva]);
        salir(200, ['ok' => true]);
    }
    salir(400, ['error' => 'Acción no válida']);
}

if ($accion === 'alertas' && $metodo === 'POST') {
    $pts = array_slice((array)(cuerpo()['puntos'] ?? []), 0, 40);
    [$todas, $ok] = alertas_smn();
    $res = [];
    foreach ($todas as $a) {
        $afect = []; $zona = '';
        foreach ($pts as $p) {
            $lat = (float)($p['lat'] ?? 999); $lng = (float)($p['lng'] ?? 999);
            if (abs($lat) > 90 || abs($lng) > 180) continue;
            foreach ($a['areas'] as $ar) foreach ($ar['polis'] as $pg) if (dentro_poli($lat, $lng, $pg)) { $afect[] = (string)($p['id'] ?? ''); $zona = $zona ?: $ar['desc']; continue 3; }
        }
        if (!$afect) continue;
        unset($a['areas']); $a['zona'] = $zona; $a['puntos'] = array_values(array_unique($afect));
        $res[] = $a;
    }
    salir(200, ['disponible' => $ok, 'alertas' => $res, 'leidas' => count($todas), 'hora' => date('c')]);
}

if ($accion === 'leer' && $metodo === 'GET') {
    $d = json_archivo(ARCHIVO, null);
    if ($d === null) salir(200, ['vacio' => true, 'rev' => 0]);
    salir(200, $d);
}

if ($accion === 'guardar' && $metodo === 'POST') {
    $j = cuerpo();
    if (!isset($j['campos'], $j['pluvios'], $j['registros']) || !is_array($j['campos']) || !is_array($j['pluvios']) || !is_array($j['registros'])) {
        salir(400, ['error' => 'Formato inválido']);
    }
    $fp = fopen(ARCHIVO . '.lock', 'c');
    if (!$fp || !flock($fp, LOCK_EX)) salir(500, ['error' => 'No se pudo bloquear el archivo']);
    $actual = json_archivo(ARCHIVO, null);
    $revActual = (int)($actual['rev'] ?? 0);
    if ((int)($j['rev'] ?? 0) !== $revActual) {
        flock($fp, LOCK_UN); fclose($fp);
        salir(409, ['error' => 'conflicto', 'actual' => $actual ?? ['rev' => 0, 'campos' => [], 'pluvios' => [], 'registros' => [], 'borrados' => []]]);
    }
    $respaldo = CARPETA . '/respaldo-' . date('Y-m-d') . '.json';
    if (file_exists(ARCHIVO) && !file_exists($respaldo)) copy(ARCHIVO, $respaldo);
    foreach (glob(CARPETA . '/respaldo-*.json') ?: [] as $f) if (filemtime($f) < time() - 60 * 86400) @unlink($f);
    $j['rev'] = $revActual + 1;
    $j['guardado'] = date('c');
    $j['usuario'] = $usuario;
    guardar_json(ARCHIVO, $j);
    flock($fp, LOCK_UN); fclose($fp);
    salir(200, ['ok' => true, 'rev' => $j['rev']]);
}

salir(400, ['error' => 'Acción no válida']);
