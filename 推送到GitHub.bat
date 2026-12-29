@echo off
chcp 936 >nul
setlocal
cd /d "%~dp0"
echo ==========================================================
echo   家谱 - 推送到你的 GitHub 仓库
echo ==========================================================
echo.
where git >nul 2>nul
if errorlevel 1 (
  echo [错误] 未找到 git 命令，请先安装 Git for Windows 后重试。
  pause
  exit /b 1
)
set "OWNER=%~1"
if "%OWNER%"=="" set /p "OWNER=请输入你的 GitHub 用户名（例如 zhangsan）: "
if "%OWNER%"=="" (
  echo [取消] 未输入用户名。
  pause
  exit /b 1
)
set "REPO=%~2"
if "%REPO%"=="" set "REPO=family-tree"
set "REMOTE=https://github.com/%OWNER%/%REPO%.git"
echo.
echo [1/4] 检查远端仓库 %REMOTE% ...
git ls-remote "%REMOTE%" >nul 2>nul
if errorlevel 1 (
  echo       未检测到该仓库，正在打开 GitHub 新建页面。
  echo       请在页面中确认：仓库名 %REPO%、可见性 Public、不要勾选 Add a README。
  echo       点击 Create repository 后回到本窗口按任意键继续。
  start "" "https://github.com/new?name=%REPO%"
  pause >nul
  git ls-remote "%REMOTE%" >nul 2>nul
  if errorlevel 1 (
    echo [错误] 仍无法访问 %REMOTE% ，请确认仓库已创建且用户名正确。
    pause
    exit /b 1
  )
)
echo [2/4] 配置远端 origin ...
if not exist ".git" (
  git init -b main >nul
)
git remote remove origin >nul 2>nul
git remote add origin "%REMOTE%"
echo [3/4] 提交本地文件 ...
git add -A
git -c user.name="%OWNER%" -c user.email="%OWNER%@users.noreply.github.com" commit -m "chore: 家谱项目与脱敏发布功能" >nul 2>nul
echo [4/4] 推送到 GitHub（首次会弹出浏览器登录，请在浏览器中完成授权）...
git push -u origin main
if errorlevel 1 (
  echo.
  echo [错误] 推送失败。常见原因：仓库尚未创建、用户名有误、或浏览器登录未完成。
  pause
  exit /b 1
)
echo.
echo 推送完成：https://github.com/%OWNER%/%REPO%
echo 接下来：
echo   1）打开家谱应用，进入「数据备份」页的「保存与发布」面板
echo   2）点击「发布设置」，填写仓库所有者 %OWNER%、仓库 %REPO%、分支 main 与访问令牌
echo   3）点击「启用 GitHub Pages」，再点击「保存并发布」
echo   固定链接：https://%OWNER%.github.io/%REPO%/published.html
echo.
pause
