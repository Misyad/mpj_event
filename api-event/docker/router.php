<?php

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$candidate = __DIR__.'/../public'.($path === '/' ? '/index.php' : $path);

if ($path !== '/' && is_file($candidate)) {
    return false;
}

require __DIR__.'/../public/index.php';
