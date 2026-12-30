# claude-task-checklist

A live task checklist for [Claude Code](https://claude.com/claude-code). It shows how far Claude is, what it is doing now, and what happened in each step.

*Em português: [veja abaixo](#em-português).*

<img src="docs/subagents.png" width="560" alt="The checklist at 3 of 5 steps: three steps done, and three subagents at work inside the current step.">

## What it shows

**Bar above the prompt:** the current step, steps done, the action running now, errors, a guess of the time left, subagents at work and how full the context is.

**Checklist** (the Details button, or `/checklist`): a timeline of the steps with the time each one took. Select a step to see the files it changed, the commands it ran, its test results and its errors. Subagents show inside the step that called them.

<img src="docs/step-details.png" width="560" alt="A finished step opened: its test results, the file it changed, the commands it ran, one error and the subagent that reviewed it.">

A toast and a short sound tell you when every step is done.

## Install

In a terminal session of Claude Code:

```
/plugin install task-checklist --marketplace patrick29/claude-task-checklist
```

The plugin is named `task-checklist`, because Claude Code reserves plugin names that start with `claude-`.

## Settings

| Setting | Values | Default |
| --- | --- | --- |
| `language` | `en`, `pt-BR` | `en` |
| `sound` | `true`, `false` | `true` |

## Good to know

- It reads the task list Claude already keeps (`update_plan` in the desktop app, `TodoWrite` and `TaskCreate`/`TaskUpdate` in the terminal). With no list and no subagent, it shows nothing.
- A file changed by a shell command shows as a command, not under Files.
- Everything stays on your machine: it makes no network calls.
- Icons and the connecting line are drawn in the desktop app and VS Code. The terminal and mobile get characters.

## Develop

```
claude plugin validate .
claude plugin test .
```

## Em português

Um checklist ao vivo das tarefas do Claude Code. A barra acima do prompt mostra a etapa atual, a ação em curso, os erros e os subagentes. O botão Detalhes, ou `/checklist`, abre a linha do tempo com os arquivos, comandos e erros de cada etapa.

Instale com o comando acima e escolha `pt-BR` na opção `language`.

## Credits

Inspired by [task-progress](https://github.com/chaekim96/task-progress) by Chae Kim. This is an independent project, not made or endorsed by Anthropic.

MIT license.
