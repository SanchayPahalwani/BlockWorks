# Security

BlockWorks is a **portfolio / demo project** — it is not intended for production use.

## AI Block Execution

The AI Block Generator executes LLM-produced `defineBlock()` bodies inside the Electron
main process. This is intentionally not sandboxed in the current version (a `vm` context
or Worker isolation would be the production path). **Do not run untrusted blocks.**

## Reporting Issues

For security concerns, open a [GitHub Issue](https://github.com/SanchayPahalwani/BlockWorks/issues)
and label it `security`. For sensitive reports, email noobhacker192@gmail.com.
