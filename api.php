<?php
/**
 * Pluvia v1.24 · rodma.dev
 * API de datos con inicio de sesión.
 *
 * - Usuarios en datos/usuarios.json (contraseñas con password_hash), fuera del repositorio.
 * - Sesión con cookie HttpOnly, Secure y SameSite=Strict; 12 h sin actividad o 30 días con «mantener».
 * - Bloqueo de 15 min tras 5 intentos fallidos por dirección IP.
 * - Toda escritura exige sesión y la cabecera X-Pluvia (protección contra envíos desde otros sitios).
 * - El primer usuario se crea con un código de activación de un solo uso (aquí solo su huella SHA-256).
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

/* ---------- administración de usuarios (solo administradores) ---------- */
if (in_array($accion, ['usuarios', 'crearUsuario', 'borrarUsuario'], true)) {
    if (rol_de($usuario) !== 'admin') salir(403, ['error' => 'Solo un administrador puede gestionar usuarios']);
    $lista = usuarios();
    if ($accion === 'usuarios' && $metodo === 'GET') {
        salir(200, ['usuarios' => array_map(fn($x) => ['usuario' => $x['u'], 'rol' => $x['rol'] ?? 'operario', 'creado' => $x['creado'] ?? null], $lista)]);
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
