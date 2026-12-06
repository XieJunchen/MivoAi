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

FastAPI installs missing templates during application startup. Image templates
also carry fingerprints for specific previously shipped definitions. Startup
upgrades only a definition whose full graph, bindings, parameters, input
catalog, topology, and output node match an allowlisted fingerprint. A local
customization prevents the upgrade.

- A recognized built-in upgrade keeps its workflow and model IDs, applies the
  new graph and parameter contract, clears prior test evidence, and disables
  the model until it passes a new test.
- Newly installed templates are disabled and marked `untested`.
- The application does not execute GPU work automatically.
- A successful workflow test enables the model.
- `defaultFor` only fills an empty image or video preference after the test
  succeeds. It never replaces a user's existing default.
- ComfyUI availability is checked when the workflow page is opened, not during
  startup, so the application still starts without a local ComfyUI.

`GET /health` reports template installation counts and any template loading
error.

## Standard image workflows

The image set contains four independent workflows.

- Qwen Image 2.1 text-to-image and multi-reference image generation, with 1K
  and 2K presets. Text-to-image uses the 25-step baseline. Multi-reference uses
  the installed Qwen Image 2.1 Turbo LoRA at 8 steps and accepts 1–16 ordered
  images.
- MiniMax H3 text-to-image and multi-reference image generation, with 2K and
  4K presets. Multi-reference accepts 1–10 ordered images.

Each workflow exposes prompt, aspect ratio, resolution, and sampler seed.
Reference order is preserved through upload and graph compilation. The Qwen
reference path pads the first image to the requested output frame and scales
additional images before conditioning. MiniMax conditioning receives each
image in order and uses the requested output dimensions.

Regenerate the matching ComfyUI editor documents and portable application
manifests from the installed node definitions:

```powershell
$env:PYTHONPATH = 'apps/api'
python scripts\build_image_workflows.py --workflow-dir 'E:\comfyui_decp\user\default\workflows'
```

The builder round-trips every generated editor document through the workflow
converter and fails if its API graph changes. It does not submit generation
jobs. Use `--object-info` with a saved ComfyUI `/object_info` response when
building without a running ComfyUI instance.

## Exporting other templates

After configuring standard video or utility workflows locally, export those
from the development database:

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
