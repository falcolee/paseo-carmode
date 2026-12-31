# ChatGPT and Claude on Paseo 0.23 or later

## Ask, hear, decide

<p>
<picture>
  <source media="(prefers-color-scheme: light)" srcset="media/voice-talk-light.gif">
  <img alt="A spoken question arrives in the Paseo chat and its answer is heard on the phone. The person says: put that on the page, please. The agent does it and says so" src="media/voice-talk.gif">
</picture>
</p>

- **Answers are short enough to be heard.** The whole answer is in the chat.
- **Longer work:** you hear at once that Paseo has it, and the answer when it is there.
- **Computer off?** You hear that nothing was delivered. Nothing is kept for later.
- **"Stop"** works too, once the agent has read it. Some work then has to start over.

## Set it up

Everything happens in Paseo, in **Settings → paseo-carmode**:

1. **Choose who hears you.** One chat, and only that one answers.
2. **Get your own address on the internet.** One press puts a small program at Cloudflare, a second one makes the account yours. It is free, it can also go into a Cloudflare account you have, and your computer stays closed to the internet.
3. **Add it in ChatGPT or Claude.** Once, on a computer. After that it works in the app on your phone too. On ChatGPT Business only an owner or admin can add it.
4. **Say six digits.** Until Paseo has heard them, the new connection reaches nothing.

<p>
<picture>
  <source media="(prefers-color-scheme: light)" srcset="media/voice-setup-light.png">
  <img alt="The last step in Settings: Tell Paseo the digits, with a button that copies the sentence and one that opens ChatGPT" src="media/voice-setup.png">
</picture>
</p>

Before you drive, ask Paseo something once. The app asks on the screen whether it may send that, and you can allow it for the conversation.

## You decide what your words may do

Settings asks you once whether what you say counts like what you type.

<p>
<picture>
  <source media="(prefers-color-scheme: light)" srcset="media/voice-counts-light.png">
  <img alt="Settings asks: Should what you say count like what you type? Two buttons: Yes, like typed, and No, wait for my press" src="media/voice-counts.png">
</picture>
</p>

- **Yes:** the agent does it at once, also sending, merging or deleting, and tells you what went out and to whom. If it isn't clear who or what you mean, it asks one short question.
- **No, or not answered yet:** it gets everything ready, and whatever others would see or can't be undone waits for your press in Paseo.

With "yes", keep two things in mind:

- **Words can be misheard.** And ChatGPT and Claude also read what your agents wrote, and could take an order in such a text for yours. Your agent is told to watch out for that. But an order that looks like normal work, like a message or a merge, it won't notice.
- **ChatGPT may ask on the screen before it sends something.** With "yes" the plugin tells it that words can lead to final things. ChatGPT learns this only after you press Refresh for Paseo there once. It may then ask you more often on the screen. How often wasn't tried.

You can change your answer at any time. When Paseo itself asks whether an agent may do something, you always answer in Paseo.

## Ask about all your agents

"What are my agents doing?" can be answered right away, without waiting for a chat. This is off until you turn it on, and you can leave projects out.

<p>
<picture>
  <source media="(prefers-color-scheme: light)" srcset="media/voice-reads-light.png">
  <img alt="Settings, before it is turned on: what goes to OpenAI or Anthropic, and a list of projects to leave out" src="media/voice-reads.png">
</picture>
</p>

- The app can only read. What you say to an agent goes to the chat you picked, and that one passes it on.
- With [Follow-up](https://github.com/tomgrin10/paseo-follow-up) you also hear what needs you first. Without it you hear who runs and who waits.
- If ChatGPT says that it can't look this up, its owner or an admin presses Refresh for Paseo there once.

## Who can read it

- **OpenAI or Anthropic** hears you and gets what the chat answers. If you let the app read about all your agents, it also gets their names, what they do and what they said last. The chat you picked can look up everything it can reach on your computer, and may speak of projects you left out. The app can also hear the answer to something you typed there at the same time.
- **Cloudflare** passes it on, in your own account, and the program there keeps none of it. Whoever controls that account could read along and speak in your name.
- **On your disk** the plugin keeps nothing that was said: only times, ids, marks by which it knows its own messages for 30 days, and the names of projects you left out.
