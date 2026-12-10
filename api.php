<?php
/**
 * Pluvia v1.18 · guardado de campos, pluviómetros y registros de lluvia.
 * Guarda todo en datos/pluvia.json (carpeta bloqueada al acceso web) con un respaldo diario.
 *
 * Clave de acceso: se define desde la app (Exportar › Proteger con clave) y se guarda cifrada
 * en datos/clave.json, fuera del repositorio. Sin ese archivo, el acceso es abierto.
 */
declare(strict_types=1);

const CARPETA = __DIR__ . '/datos';
const ARCHIVO = CARPETA . '/pluvia.json';
const ARCHIVO_CLAVE = CARPETA . '/clave.json';
const MAX_BYTES = 12 * 1024 * 1024;
// Orígenes que pueden enviar datos (la versión de GitHub Pages, para trasladar lo cargado allí)
const ORIGENES = ['https://rmc4bral.github.io'];

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

$origen = $_SERVER['HTTP_ORIGIN'] ?? '';
if (in_array($origen, ORIGENES, true)) {
    header('Access-Control-Allow-Origin: ' . $origen);
    header('Vary: Origin');
    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, X-Clave');
    header('Access-Control-Max-Age: 600');
}
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') { http_response_code(204); exit; }

function salir(int $codigo, array $datos): void {
    http_response_code($codigo);
    echo json_encode($datos, JSON_UNESCAPED_UNICODE);
    exit;
}

if (!is_dir(CARPETA) && !mkdir(CARPETA, 0755, true)) salir(500, ['error' => 'No se pudo crear la carpeta de datos']);
if (!file_exists(CARPETA . '/.htaccess')) {
    file_put_contents(CARPETA . '/.htaccess', "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\n");
}

function hashClave(): ?string {
    if (!file_exists(ARCHIVO_CLAVE)) return null;
    $j = json_decode((string)file_get_contents(ARCHIVO_CLAVE), true);
    return is_array($j) && !empty($j['hash']) ? (string)$j['hash'] : null;
}
function claveValida(?string $hash): bool {
    if ($hash === null) return true;
    $k = (string)($_SERVER['HTTP_X_CLAVE'] ?? '');
    return $k !== '' && password_verify($k, $hash);
}
function leer(): ?array {
    if (!file_exists(ARCHIVO)) return null;
    $j = json_decode((string)file_get_contents(ARCHIVO), true);
    return is_array($j) ? $j : null;
}

$accion = $_GET['accion'] ?? '';
$metodo = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$hash = hashClave();

if ($accion === 'estado') salir(200, ['protegida' => $hash !== null]);

if (!claveValida($hash)) {
    usleep(400000); // freno a los intentos repetidos
    salir(401, ['error' => 'clave']);
}

if ($accion === 'clave' && $metodo === 'POST') {
    $j = json_decode((string)file_get_contents('php://input'), true);
    $nueva = is_array($j) ? (string)($j['nueva'] ?? '') : '';
    if (mb_strlen($nueva) < 6 || mb_strlen($nueva) > 64) salir(400, ['error' => 'La clave debe tener entre 6 y 64 caracteres']);
    file_put_contents(ARCHIVO_CLAVE, json_encode(['hash' => password_hash($nueva, PASSWORD_DEFAULT), 'fecha' => date('c')]), LOCK_EX);
    salir(200, ['ok' => true]);
}

if ($accion === 'leer' && $metodo === 'GET') {
    $d = leer();
    if ($d === null) salir(200, ['vacio' => true, 'rev' => 0]);
    salir(200, $d);
}

if ($accion === 'guardar' && $metodo === 'POST') {
    $raw = file_get_contents('php://input');
    if ($raw === false || strlen($raw) > MAX_BYTES) salir(413, ['error' => 'Datos demasiado grandes']);
    $j = json_decode($raw, true);
    if (!is_array($j) || !isset($j['campos'], $j['pluvios'], $j['registros']) || !is_array($j['campos']) || !is_array($j['pluvios']) || !is_array($j['registros'])) {
        salir(400, ['error' => 'Formato inválido']);
    }

    $fp = fopen(ARCHIVO . '.lock', 'c');
    if (!$fp || !flock($fp, LOCK_EX)) salir(500, ['error' => 'No se pudo bloquear el archivo']);

    $actual = leer();
    $revActual = (int)($actual['rev'] ?? 0);
    if ((int)($j['rev'] ?? 0) !== $revActual) {
        flock($fp, LOCK_UN); fclose($fp);
        salir(409, ['error' => 'conflicto', 'actual' => $actual ?? ['rev' => 0, 'campos' => [], 'pluvios' => [], 'registros' => [], 'borrados' => []]]);
    }

    $respaldo = CARPETA . '/respaldo-' . date('Y-m-d') . '.json';
    if (file_exists(ARCHIVO) && !file_exists($respaldo)) copy(ARCHIVO, $respaldo);
    foreach (glob(CARPETA . '/respaldo-*.json') ?: [] as $f) {
        if (filemtime($f) < time() - 60 * 86400) @unlink($f);
    }

    $j['rev'] = $revActual + 1;
    $j['guardado'] = date('c');
    $tmp = ARCHIVO . '.tmp';
    if (file_put_contents($tmp, json_encode($j, JSON_UNESCAPED_UNICODE)) === false || !rename($tmp, ARCHIVO)) {
        flock($fp, LOCK_UN); fclose($fp);
        salir(500, ['error' => 'No se pudo escribir']);
    }
    flock($fp, LOCK_UN); fclose($fp);
    salir(200, ['ok' => true, 'rev' => $j['rev']]);
}

salir(400, ['error' => 'Acción no válida']);
