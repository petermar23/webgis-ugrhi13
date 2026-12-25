@echo off
chcp 65001 > nul
title PORTFÓLIO WEBGIS - UGRHI 13 - TIETÊ-JACARÉ (SP)
echo ============================================================================
echo   INICIANDO SERVIDOR LOCAL PARA O PORTFÓLIO WEBGIS (UGRHI 13 - TIETÊ-JACARÉ)
echo ============================================================================
echo.
start "" "http://127.0.0.1:8765/"
python -m http.server 8765 --bind 127.0.0.1
