@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo تشغيل مولّد الصور المحلي (SDXL-Turbo على كرت الشاشة)...
echo أول تشغيل قد يستغرق دقائق لتنزيل النموذج مرة واحدة.
python imggen.py
pause
