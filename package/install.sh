#!/bin/bash
# agy-zh：Antigravity 中文插件，macOS 一行命令安装。在“终端”里运行：
#   安装：curl -fsSL https://cdn.jsdelivr.net/gh/ncdeng/agy-zh-pack@main/package/install.sh | bash
#   卸载：curl -fsSL https://cdn.jsdelivr.net/gh/ncdeng/agy-zh-pack@main/package/install.sh | bash -s uninstall
# 做的事：找到 Antigravity 自带的 Node（Antigravity Helper），下载 package/web-install.mjs 并运行它；
# 它再下载最新版的插件文件和安装程序 setup.mjs，结果和安装包里的“一键安装.command”一样。
# 整个脚本包在 main 函数里，最后一行才调用：经管道运行时 bash 边读边执行，这样读完整个脚本才开始做事。
# 安装程序要问问题，而标准输入是管道（就是这个脚本），所以回答从 /dev/tty 读；没有终端时按默认回答。
# 测试用环境变量：AGY_ZH_REF（用这个提交或分支代替 main）、AGY_ZH_APP（Antigravity.app 的位置）。

main() {
  local action="${1:-install}"
  case "$action" in
    install|uninstall) ;;
    *) echo "  用法：bash install.sh [install|uninstall]"; return 2 ;;
  esac
  if [ "$(uname -s)" != "Darwin" ]; then
    echo "  这个脚本只用于 macOS。Windows 请在 PowerShell 里运行 README 里的那一行命令。"
    return 1
  fi
  local app="${AGY_ZH_APP:-/Applications/Antigravity.app}"
  [ -d "$app" ] || app="$HOME/Applications/Antigravity.app"
  local node="$app/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper"
  if [ ! -x "$node" ]; then
    echo "  没找到 Antigravity.app。请先安装 Antigravity 并登录一次，再运行这一行命令。"
    return 1
  fi

  local ref="${AGY_ZH_REF:-main}" tmp host url got=""
  tmp="$(mktemp -d "${TMPDIR:-/tmp}/agy-zh-web.XXXXXX")" || return 1
  for host in cdn.jsdelivr.net fastly.jsdelivr.net gcore.jsdelivr.net raw.githubusercontent.com; do
    if [ "$host" = raw.githubusercontent.com ]; then
      url="https://raw.githubusercontent.com/ncdeng/agy-zh-pack/$ref/package/web-install.mjs"
    else
      url="https://$host/gh/ncdeng/agy-zh-pack@$ref/package/web-install.mjs"
    fi
    if curl -fsSL --connect-timeout 10 --max-time 60 "$url" -o "$tmp/web-install.mjs" 2>/dev/null && [ -s "$tmp/web-install.mjs" ]; then
      got="$host"
      break
    fi
  done
  if [ -z "$got" ]; then
    echo "  下载失败：连不上 jsDelivr 和 GitHub。请检查网络后再试；也可以从 https://github.com/ncdeng/agy-zh-pack/releases/latest 下载安装包安装。"
    rm -rf "$tmp"
    return 1
  fi

  local code=0
  if (exec </dev/tty) 2>/dev/null; then
    AGY_ZH_MIRROR="$got" NODE_USE_ENV_PROXY=1 ELECTRON_RUN_AS_NODE=1 "$node" "$tmp/web-install.mjs" "$action" </dev/tty || code=$?
  else
    AGY_ZH_MIRROR="$got" NODE_USE_ENV_PROXY=1 ELECTRON_RUN_AS_NODE=1 "$node" "$tmp/web-install.mjs" "$action" </dev/null || code=$?
  fi
  rm -rf "$tmp"
  return "$code"
}

main "$@"
