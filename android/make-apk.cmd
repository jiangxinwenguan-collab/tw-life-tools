@echo off
rem Build the signed release APK into app\build\outputs (path shown at the end).
setlocal
set JAVA_HOME=C:\Users\User\android-dev\jdk
set ANDROID_HOME=C:\Users\User\android-dev\sdk
cd /d "%~dp0"
call "%~dp0gradlew.bat" testReleaseUnitTest lintRelease assembleRelease --no-daemon --console=plain %*
if errorlevel 1 exit /b 1
echo APK: %~dp0app\build\outputs\apk\release\app-release.apk
