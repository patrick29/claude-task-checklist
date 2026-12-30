# claude-task-checklist

A Claude Code plugin that adds a live task checklist and a progress bar to [Claude Code](https://claude.com/claude-code). It shows how far Claude is, what it is doing now, and what happened in each step.

*Em português: [veja abaixo](#em-português).*

![The checklist at 3 of 5 steps: three steps done, and three subagents at work inside the current step.](docs/subagents.png)

## What it shows

**Progress bar above the prompt:** the current step, steps done, the action running now, errors, a guess of the time left, subagents at work and how full the context is.

**Checklist** (the Details button, or `/checklist`): a timeline of the steps with the time each one took. Select a step to see the files it changed, the commands it ran, its test results and its errors. Subagents show inside the step that called them.

**One checklist per session:** each request adds its steps below the ones before. Done steps stay, and so do the ones an earlier request left unfinished, so you can see what is still open.

![A finished step opened: its test results, the file it changed, the commands it ran, one error and the subagent that reviewed it.](docs/step-details.png)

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
- The checklist lasts until the session ends. `/clear`, and resuming a closed session, start an empty one.
- A step left unfinished is checked off only if Claude lists it again with the same name.
- A file changed by a shell command shows as a command, not under Files.
- Everything stays on your machine: it makes no network calls.
- Icons and the connecting line are drawn in the desktop app and VS Code. The terminal and mobile get characters.

## Develop

```
claude plugin validate .
claude plugin test .
```

## Em português

Um plugin para o Claude Code que mostra um checklist ao vivo das tarefas e uma barra de progresso.

**Barra de progresso acima do prompt:** a etapa atual, as etapas prontas, a ação em curso, os erros, uma estimativa do tempo que falta, os subagentes em trabalho e o uso do contexto.

**Checklist** (o botão Detalhes, ou `/checklist`): a linha do tempo das etapas, com a duração de cada uma. Selecione uma etapa para ver os arquivos alterados, os comandos, o resultado dos testes e os erros. Os subagentes aparecem dentro da etapa que os chamou.

**Um checklist por sessão:** cada pedido soma as etapas dele abaixo das anteriores. As etapas prontas continuam na lista, e as que um pedido anterior deixou sem terminar também. Assim você vê o que ainda está em aberto.

Um aviso e um som curto informam quando todas as etapas terminam.

Para instalar, use este comando em uma sessão do Claude Code no terminal:

```
/plugin install task-checklist --marketplace patrick29/claude-task-checklist
```

Depois, escolha `pt-BR` na opção `language`. Para desligar o som, mude `sound` para `false`.

O plugin lê a lista de tarefas que o Claude já mantém. Tudo fica na sua máquina: ele não faz chamadas de rede.

## Credits

Inspired by [task-progress](https://github.com/chaekim96/task-progress) by Chae Kim. This is an independent project, not made or endorsed by Anthropic.

MIT license.
