@echo off
rem Compile + lint + unit tests only. Does NOT build an APK.
setlocal
set JAVA_HOME=C:\Users\User\android-dev\jdk
set ANDROID_HOME=C:\Users\User\android-dev\sdk
cd /d "%~dp0"
call "%~dp0gradlew.bat" testDebugUnitTest lintDebug --no-daemon --console=plain %*
