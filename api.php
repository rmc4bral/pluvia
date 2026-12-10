<?php
/**
 * Pluvia v1.05 · guardado de campos, pluviómetros y registros de lluvia.
 * Guarda todo en datos/pluvia.json (carpeta bloqueada al acceso web) con un respaldo diario.
 *
 * CLAVE: dejala vacía para uso abierto, o escribí una clave y la app la pedirá una vez por dispositivo.
 */
declare(strict_types=1);

const CLAVE   = '';
const CARPETA = __DIR__ . '/datos';
const ARCHIVO = CARPETA . '/pluvia.json';
const MAX_BYTES = 12 * 1024 * 1024;

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function salir(int $codigo, array $datos): void {
    http_response_code($codigo);
    echo json_encode($datos, JSON_UNESCAPED_UNICODE);
    exit;
}

if (CLAVE !== '') {
    $k = $_SERVER['HTTP_X_CLAVE'] ?? '';
    if (!hash_equals(CLAVE, (string)$k)) salir(401, ['error' => 'clave']);
}

if (!is_dir(CARPETA) && !mkdir(CARPETA, 0755, true)) salir(500, ['error' => 'No se pudo crear la carpeta de datos']);
if (!file_exists(CARPETA . '/.htaccess')) {
    file_put_contents(CARPETA . '/.htaccess', "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\n");
}

function leer(): ?array {
    if (!file_exists(ARCHIVO)) return null;
    $j = json_decode((string)file_get_contents(ARCHIVO), true);
    return is_array($j) ? $j : null;
}

$accion = $_GET['accion'] ?? '';
$metodo = $_SERVER['REQUEST_METHOD'] ?? 'GET';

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
