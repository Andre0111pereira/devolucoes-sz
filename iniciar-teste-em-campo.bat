@echo off
chcp 65001 >nul
title Devolucoes e Assistencia - teste em campo
cd /d "%~dp0"
echo.
echo  Sistema de Devolucoes e Assistencia - TESTE EM CAMPO
echo  ----------------------------------------------------
echo  Deixe esta janela aberta enquanto a equipe estiver usando.
echo  Os dados ficam no arquivo dados-campo.json desta pasta (faca copias de seguranca).
echo.
echo  Enderecos para abrir nos outros computadores da rede:
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do for /f "tokens=*" %%b in ("%%a") do echo     http://%%b:5180
echo.
if not exist node_modules call npm install
call npm run campo
pause
