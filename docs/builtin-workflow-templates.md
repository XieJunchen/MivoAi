# Built-in workflow templates

MivoAi can ship versioned workflow form templates without shipping a local
SQLite database. Templates live in:

```text
apps/api/app/modules/workflows/builtin_templates/
```

Each JSON file is self-contained: it includes the API workflow graph, parameter
schema, bindings, input catalog, topology, output node, capability, and optional
default role.

## Startup behavior

FastAPI installs missing templates during application startup.

- Existing workflows are never overwritten.
- Newly installed templates are disabled and marked `untested`.
- The application does not execute GPU work automatically.
- A successful workflow test enables the model.
- `defaultFor` only fills an empty image or video preference after the test
  succeeds. It never replaces a user's existing default.
- ComfyUI availability is checked when the workflow page is opened, not during
  startup, so the application still starts without a local ComfyUI.

`GET /health` reports template installation counts and any template loading
error.

## Exporting templates

After configuring standard workflows locally, export them from the development
database:

```powershell
python scripts\export_workflow_templates.py
```

The exporter stores stable template IDs based on each template slug. Do not
commit the local SQLite database itself.

## Runtime requirements

Templates share form configuration, not machine-specific dependencies. Other
users still need the referenced ComfyUI workflow file, custom nodes, model
weights, and a successful local test. Cloud model credentials are never part of
workflow templates.
