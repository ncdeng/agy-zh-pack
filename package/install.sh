#!/bin/bash
# agy-zh：Antigravity 中文插件，macOS 一行命令安装。在“终端”里运行：
#   安装：curl -fsSL https://cdn.jsdelivr.net/gh/ncdeng/agy-zh-pack@main/package/install.sh | bash
#   卸载：curl -fsSL https://cdn.jsdelivr.net/gh/ncdeng/agy-zh-pack@main/package/install.sh | bash -s uninstall
# 做的事：找到 Antigravity 自带的 Node（Antigravity Helper），下载 package/web-install.mjs 并运行它；
# 它再下载最新版的插件文件和安装程序 setup.mjs，结果和安装包里的“一键安装.command”一样。
# 整个脚本包在 main 函数里，最后一行才调用：经管道运行时 bash 边读边执行，这样读完整个脚本才开始做事。
# 安装程序要问问题，而标准输入是管道（就是这个脚本），所以回答从 /dev/tty 读；没有终端时按默认回答。
# 环境变量：AGY_ZH_REF（用这个提交或分支，不问 GitHub；测试用）、AGY_ZH_APP（Antigravity.app 的位置）、
# AGY_ZH_LANG（提示用的语言 zh / en；没设时，macOS 的首选语言列表或地区里有中文就用中文，其余用英文）。

main() {
  local action="${1:-install}" lang
  case "${AGY_ZH_LANG:-}" in
    zh|en) lang="$AGY_ZH_LANG" ;;
    *) if { defaults read -g AppleLanguages; defaults read -g AppleLocale; } 2>/dev/null | grep -qiE '(^|[^a-z])zh([-_"]|$)'; then lang=zh; else lang=en; fi ;;
  esac
  msg() { if [ "$lang" = zh ]; then echo "  $2"; else echo "  $1"; fi; } # msg 英文 中文
  case "$action" in
    install|uninstall) ;;
    *) msg "usage: bash install.sh [install|uninstall]" "用法：bash install.sh [install|uninstall]"; return 2 ;;
  esac
  if [ "$(uname -s)" != "Darwin" ]; then
    msg "This script is for macOS only. On Windows, run the line from the README in PowerShell." "这个脚本只用于 macOS。Windows 请在 PowerShell 里运行 README 里的那一行命令。"
    return 1
  fi
  local app="${AGY_ZH_APP:-/Applications/Antigravity.app}"
  [ -d "$app" ] || app="$HOME/Applications/Antigravity.app"
  local node="$app/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper"
  if [ ! -x "$node" ]; then
    msg "Antigravity.app was not found. Install Antigravity and sign in once, then run this line again." "没找到 Antigravity.app。请先安装 Antigravity 并登录一次，再运行这一行命令。"
    return 1
  fi

  # 先问 GitHub main 最新的提交，按提交下载：jsDelivr 按分支（@main）缓存，节点可能好几个小时都给旧文件（见 lib/remote-source.mjs）。
  # 问不到就按分支下载，web-install.mjs 再自己找最新版本
  local ref="${AGY_ZH_REF:-}" sha tmp host url got=""
  if [ -z "$ref" ]; then
    sha="$(curl -fsS --connect-timeout 8 --max-time 10 -H 'Accept: application/vnd.github.sha' https://api.github.com/repos/ncdeng/agy-zh-pack/commits/main 2>/dev/null)"
    case "$sha" in
      *[!0-9a-f]*|'') ;;
      *) [ "${#sha}" -eq 40 ] && ref="$sha" ;;
    esac
  fi
  tmp="$(mktemp -d "${TMPDIR:-/tmp}/agy-zh-web.XXXXXX")" || return 1
  for host in cdn.jsdelivr.net fastly.jsdelivr.net gcore.jsdelivr.net raw.githubusercontent.com; do
    if [ "$host" = raw.githubusercontent.com ]; then
      url="https://raw.githubusercontent.com/ncdeng/agy-zh-pack/${ref:-main}/package/web-install.mjs"
    else
      url="https://$host/gh/ncdeng/agy-zh-pack@${ref:-main}/package/web-install.mjs"
    fi
    if curl -fsSL --connect-timeout 10 --max-time 60 "$url" -o "$tmp/web-install.mjs" 2>/dev/null && [ -s "$tmp/web-install.mjs" ]; then
      got="$host"
      break
    fi
  done
  if [ -z "$got" ]; then
    msg "Download failed: jsDelivr and GitHub cannot be reached. Check the network and try again, or download the package from https://github.com/ncdeng/agy-zh-pack/releases/latest" "下载失败：连不上 jsDelivr 和 GitHub。请检查网络后再试；也可以从 https://github.com/ncdeng/agy-zh-pack/releases/latest 下载安装包安装。"
    rm -rf "$tmp"
    return 1
  fi

  # 问到了提交就交给 web-install.mjs（AGY_ZH_REF），它用同一个提交取版本号和安装程序
  # 语言：认出中文才传给它；传 en 的话，英文系统上选过中文界面的人（setup.mjs 会看 look.json）也会变成英文
  local code=0
  if [ "$lang" = zh ]; then export AGY_ZH_LANG=zh; fi
  if (exec </dev/tty) 2>/dev/null; then
    AGY_ZH_REF="$ref" AGY_ZH_MIRROR="$got" NODE_USE_ENV_PROXY=1 ELECTRON_RUN_AS_NODE=1 "$node" "$tmp/web-install.mjs" "$action" </dev/tty || code=$?
  else
    AGY_ZH_REF="$ref" AGY_ZH_MIRROR="$got" NODE_USE_ENV_PROXY=1 ELECTRON_RUN_AS_NODE=1 "$node" "$tmp/web-install.mjs" "$action" </dev/null || code=$?
  fi
  rm -rf "$tmp"
  return "$code"
}

main "$@"
