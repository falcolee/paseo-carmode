# paseo-carmode

在 Paseo 的当前会话里点击 **Car mode**，就能用语音提问、收听回复和重播上一条回答。插件复用 Paseo 的语音设置。

## 安装

在运行 Paseo 的电脑上执行以下命令。

```sh
git clone https://github.com/falcolee/paseo-carmode.git
cd paseo-carmode
paseo plugin install "$PWD"
```

- **Paseo 0.22.1** 支持从会话进入车载模式。插件会将语音消息标记为需要确认。
- **Paseo 0.23 及以上** 可在 **Settings → paseo-carmode** 设置语音授权和[外部应用连接](docs/external-apps.md)。

## iPhone、iPad 和 Android App

1. 在当前会话点击 **Car mode** 进入深色全屏。点大麦克风，看到 **正在听** 后说一句话。
2. 说完点红色方块 **结束并发送**，或停顿约 0.8 秒等待自动结束。插件关闭麦克风后转写并发送到当前会话。点 **退出** 可取消正在进行的录音。每次录音限 20 秒，超时丢弃本次录音。
3. 回复以大字显示并自动朗读。长回复只取开头约 100 字，尽量在句末停止，全文保留在会话里。
4. 点 **重播** 再听一次，点麦克风开始下一轮。点 **退出** 或切到后台结束车载会话。已开始的朗读可能继续播完。

全屏界面参考 [car-assistant](https://github.com/logan-7743/car-assistant)。录音依赖 Paseo 内置的 ExpoTwoWayAudio 模块，已在 iPhone 上验证全屏入口，录音结束和发送仍待真机复测。如果显示“当前 Paseo 未提供原生录音模块”，说明这个客户端没有向插件提供所需的接口。

<p>
  <img src="docs/media/native-send.png" width="285" alt="深色全屏车载模式和大麦克风按钮">
  <img src="docs/media/native-repeat.png" width="285" alt="车载模式中的简短回复和重播按钮">
</p>

## 浏览器免提操作

停车时打开会话，点击输入框上方的 **Car mode**，允许麦克风访问。看到 **Listening** 后，在一句话里说出唤醒词和问题。请保持页面在前台，每次发言控制在 20 秒内。

| 操作 | 中文 | English |
| --- | --- | --- |
| 向当前会话提问 | 你好助手，查询进度 | Hey assistant, what’s the status? |
| 重播上一条回复 | 重复回答 | Repeat reply |
| 退出 | 退出车载模式 | Stop car mode |

播放回复时暂停监听，播完自动恢复。播放中可点击 **Stop car mode**。关闭面板或切到后台会结束监听，已经提交的任务仍会运行。

## 语音服务

启动时，插件从 Paseo 服务端的 `$PASEO_HOME/config.json`（默认 `~/.paseo/config.json`）读取已启用的 OpenAI 兼容配置。密钥留在服务端。

- 识别优先使用 `features.voiceMode.stt`，其次使用 `features.dictation.stt`。中文识别可将 `language` 设为 `zh`。
- 合成使用 `features.voiceMode.tts`。App 合成失败时保留文字结果，Web 可尝试浏览器朗读。
- App 需要启用兼容的语音识别服务。Web 支持浏览器语音识别，麦克风需要 HTTPS 或 localhost。

使用独立的 fish-shim 时，在 Paseo 的识别和合成设置中填写同一个兼容服务地址，例如 `http://127.0.0.1:8900/v1`（与 Paseo 同机）。由 shim 选择豆包识别及 Fish Audio 或 Edge TTS 合成。远程服务请使用 HTTPS。

App 会自动发送本次录音的转写结果，附近的人声也可能被识别。Web 使用服务端识别时，先转写，再检查唤醒词。回复内容会发给合成服务。语音授权开启后，语音指令可与键入的指令具有相同权限。

## 开发

```sh
npm ci
npm run verify
```

参阅[会话与语音流程](docs/design.md)、[登录](docs/sign-in.md)和[中继](docs/relay.md)。

## License

基于 Tom Gringauz 的 [Paseo by voice](https://github.com/tomgrin10/paseo-by-voice)，登录流程源自 Roman Yarmolenko 的 [God Mode](https://github.com/devXpro/paseo-god-mode-plugin)。遵循 [MIT 许可](LICENSE)。
