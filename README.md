# paseo-carmode

在 Paseo 的当前会话里点击 **Car mode**，就能用语音提问、收听回复和重播上一条回答。插件复用 Paseo 的语音设置。

## 安装

在运行 Paseo 的电脑上执行以下命令，直接从 GitHub 安装：

```sh
paseo plugin install git:falcolee/paseo-carmode
```

也可以固定某个版本或改用本地目录：

```sh
paseo plugin install git:falcolee/paseo-carmode --ref v0.1.0-beta.12
git clone https://github.com/falcolee/paseo-carmode.git && paseo plugin install "$PWD"
```

更新已安装的插件：`paseo plugin update paseo-carmode`，之后用 `paseo plugin reload paseo-carmode` 重载。

- **Paseo 0.22.1** 支持从会话进入车载模式。插件会将语音消息标记为需要确认。
- **Paseo 0.23 及以上** 的 **Settings → Paseo Carmode** 可切换车载界面语言，并调整语音识别与朗读的网络超时（默认 110 秒和 45 秒，5 到 300 秒）与每次录音最长秒数（默认 60 秒，5 到 120 秒）。改动在下次进入车载模式时生效。

## iPhone、iPad 和 Android App

车载界面默认使用英文。在 **Settings → paseo-carmode → Car mode language** 选择 **中文**。语音识别语言和朗读音色由 Paseo 的语音服务设置决定。

1. 打开当前会话的 **Car mode / 车载模式**，点 **Tap to speak / 点击说话**。
2. 说完点红色方块 **Tap to send / 结束并发送**，或停顿约 0.8 秒。录音默认最长 60 秒，可在设置中改为 5 到 120 秒；超时或点退出会丢弃当前录音。
3. 屏幕预览最多四行，完整的回复正文按顺序朗读。代码块、表格和链接地址会被过滤。
4. 点 **Stop reading / 停止朗读** 即可中断并开始下一轮。点 **Replay / 重播** 从头收听。退出或切到后台会停止朗读并关闭麦克风。

合成超时、网络中断或服务端暂时不可用时，插件会自动重试一次。仍然失败时，屏幕显示原因，点 **Retry audio / 重试朗读** 从失败的片段继续，提问仅发送一次。认证失败、请求被拒绝或限流时会直接提示原因。

全屏界面参考 [car-assistant](https://github.com/logan-7743/car-assistant)。录音和播放分别使用 Paseo 内置的 ExpoTwoWayAudio 和 ExpoAudio。已在 iPhone 上验证录音和发送，新版播放中断功能待真机复测。

<p>
  <img src="docs/media/native-send.png" width="285" alt="深色全屏车载模式和大麦克风按钮">
  <img src="docs/media/native-repeat.png" width="285" alt="全屏回复预览与停止朗读按钮">
</p>

## 浏览器免提操作

停车时打开会话，点击输入框上方的 **Car mode**，允许麦克风访问。看到 **Listening** 后，在一句话里说出唤醒词和问题。请保持页面在前台，每次发言不超过设置的最长录音时间（默认 60 秒）。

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

App 会自动发送本次录音的转写结果，附近的人声也可能被识别。Web 使用服务端识别时，先转写，再检查唤醒词。回复内容会发给合成服务。此前已开启语音确认的用户，语音指令仍可与键入的指令具有相同权限。

## 开发

```sh
npm ci
npm run verify
```

参阅[会话与语音流程](docs/design.md)、[登录](docs/sign-in.md)和[中继](docs/relay.md)。

## License

基于 Tom Gringauz 的 [Paseo by voice](https://github.com/tomgrin10/paseo-by-voice)，登录流程源自 Roman Yarmolenko 的 [God Mode](https://github.com/devXpro/paseo-god-mode-plugin)。遵循 [MIT 许可](LICENSE)。
