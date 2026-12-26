---
name: prompt-lens
description: >-
  Open the 语镜 (Prompt Lens) interactive prompt-expansion and term-chip workbench in the
  side pane. Use when the user asks to open 语镜 / Prompt Lens, expand or refine a prompt
  visually, inspect professional terms with swappable dropdown menus, or prepare a
  polished prompt before sending it to the conversation.
---

# 语镜 · Prompt Lens

Use the `open_prompt_lens` MCP tool whenever the user wants to visually expand, inspect, annotate, or interactively refine a prompt (including requests like "打开语镜", "用语镜润色", or "open Prompt Lens").

- If the user asks to open the workbench without a prompt, call `open_prompt_lens` with `{}`.
- If the user already gave a brief prompt (for example, an image scene, a backend feature, or a writing goal), pass it as `initialPrompt` and optionally set `domain` (`"auto"`, `"image"`, `"code"`, or `"writing"`).
- Do not fabricate or rewrite the prompt yourself in place of opening the tool — let the user inspect the highlighted term chips and choose replacements inside the side pane.
