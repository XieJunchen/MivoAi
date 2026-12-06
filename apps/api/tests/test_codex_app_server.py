import asyncio
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.adapters.codex.app_server import (
    AGENT_INSTRUCTIONS,
    DISABLED_PLUGIN_IDS,
    THREAD_CONFIG,
    CodexAppServerClient,
    _subprocess_startup_options,
)
from app.adapters.codex.runtime import codex_runtime_signature
from app.delivery.agent.media_tools import media_dynamic_tool_specs
from app.shared.errors import AppServerError


def test_subprocess_startup_hides_windows_console(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.adapters.codex.app_server.os.name",
        "nt",
    )
    monkeypatch.setattr(
        "app.adapters.codex.app_server."
        "subprocess.CREATE_NO_WINDOW",
        0x08000000,
        raising=False,
    )

    assert _subprocess_startup_options() == {"creationflags": 0x08000000}


def test_subprocess_startup_options_are_empty_off_windows(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.adapters.codex.app_server.os.name",
        "posix",
    )

    assert _subprocess_startup_options() == {}


@pytest.mark.parametrize(
    ("account_result", "authenticated", "account_authenticated", "requires_auth"),
    [
        ({"account": None, "requiresOpenaiAuth": False}, True, False, False),
        ({"account": None, "requiresOpenaiAuth": True}, False, False, True),
        ({"account": {"type": "apiKey"}, "requiresOpenaiAuth": True}, True, True, True),
        ({"account": None}, False, False, None),
    ],
)
def test_start_reports_provider_authentication_requirements(
    monkeypatch, tmp_path, account_result, authenticated, account_authenticated, requires_auth
) -> None:
    binary = tmp_path / "codex.exe"
    binary.touch()
    (tmp_path / "codex-code-mode-host.exe").touch()
    client = CodexAppServerClient(
        binary, tmp_path / "workspace", tmp_path / "protocol.log", protocol_logging_enabled=False
    )
    process = MagicMock(returncode=None)
    process.wait = AsyncMock()
    spawn = AsyncMock(return_value=process)
    monkeypatch.setattr(
        "app.adapters.codex.app_server."
        "asyncio.create_subprocess_exec",
        spawn,
    )
    monkeypatch.setattr(client, "_read_stdout", AsyncMock())
    monkeypatch.setattr(client, "_read_stderr", AsyncMock())
    monkeypatch.setattr(client, "notify", AsyncMock())
    request = AsyncMock(side_effect=[{"userAgent": "codex-test"}, account_result])
    monkeypatch.setattr(client, "request", request)

    async def run() -> None:
        assert client.status()["authenticated"] is False
        assert client.status()["requiresOpenaiAuth"] is None
        await client.start()
        try:
            status = client.status()
            assert status["running"] is True
            assert status["authenticated"] is authenticated
            assert status["accountAuthenticated"] is account_authenticated
            assert status["requiresOpenaiAuth"] is requires_auth
            request.assert_any_await("account/read", {"refreshToken": False}, timeout=20)
            assert spawn.call_args.kwargs.items() >= _subprocess_startup_options().items()
        finally:
            await client.stop()
        assert client.status()["running"] is False
        assert client.status()["authenticated"] is False
        assert client.status()["requiresOpenaiAuth"] is None

    asyncio.run(run())


def test_create_thread_uses_project_workspace(monkeypatch, tmp_path) -> None:
    tools = media_dynamic_tool_specs()
    client = CodexAppServerClient(
        tmp_path / "codex",
        tmp_path / "workspace",
        tmp_path / "protocol.log",
        protocol_logging_enabled=False,
        dynamic_tools=tools,
    )
    request = AsyncMock(return_value={"thread": {"id": "web-thread"}})
    monkeypatch.setattr(client, "request", request)

    thread_id = asyncio.run(client.create_thread(tmp_path / "project"))

    assert thread_id == "web-thread"
    params = request.await_args.args[1]
    assert params["ephemeral"] is False
    assert params["cwd"] == str(tmp_path / "project")
    assert params["config"]["mcp_servers.node_repl.enabled"] is False
    assert params["disabledPluginIds"] == DISABLED_PLUGIN_IDS
    assert params["dynamicTools"] == tools
    assert params["developerInstructions"] == AGENT_INSTRUCTIONS
    assert {tool["name"] for tool in params["dynamicTools"]} >= {
        "zaojing_get_drama_canvas", "zaojing_update_drama_canvas",
    }


def test_chat_resumes_thread_not_loaded_after_restart(monkeypatch, tmp_path) -> None:
    client = CodexAppServerClient(
        tmp_path / "codex",
        tmp_path / "workspace",
        tmp_path / "protocol.log",
        protocol_logging_enabled=False,
    )
    monkeypatch.setattr(client, "start", AsyncMock())
    create_thread = AsyncMock(return_value="fresh-thread")
    monkeypatch.setattr(client, "create_thread", create_thread)
    request = AsyncMock(
        side_effect=[
            {"thread": {"id": "stale-thread"}},
            {"turn": {"id": "turn-1"}},
            {},
        ]
    )
    monkeypatch.setattr(client, "request", request)

    async def run() -> None:
        iterator = client.chat("hello", "stale-thread", tmp_path / "project")
        event = await anext(iterator)
        assert event["threadId"] == "stale-thread"
        await iterator.aclose()

    asyncio.run(run())
    create_thread.assert_not_awaited()
    assert request.await_args_list[0].args[0] == "thread/resume"
    assert request.await_args_list[0].args[1]["config"] == THREAD_CONFIG
    assert (
        request.await_args_list[0].args[1]["disabledPluginIds"]
        == DISABLED_PLUGIN_IDS
    )
    assert request.await_args_list[1].args[0] == "turn/start"
    assert request.await_args_list[0].args[1]["developerInstructions"] == AGENT_INSTRUCTIONS
    assert request.await_args_list[2].args[0] == "turn/interrupt"
    assert request.await_args_list[2].args[1]["turnId"] == "turn-1"
    params = request.await_args_list[1].args[1]
    assert params["cwd"] == str((tmp_path / "project").resolve())
    assert params["sandboxPolicy"] == {
        "type": "workspaceWrite",
        "writableRoots": [str((tmp_path / "project").resolve())],
        "networkAccess": False,
        "excludeTmpdirEnvVar": False,
        "excludeSlashTmp": False,
    }


def test_chat_timeout_interrupts_unfinished_turn(monkeypatch, tmp_path) -> None:
    client = CodexAppServerClient(
        tmp_path / "codex",
        tmp_path / "workspace",
        tmp_path / "protocol.log",
        protocol_logging_enabled=False,
    )
    monkeypatch.setattr(client, "start", AsyncMock())
    request = AsyncMock(
        side_effect=[
            {"thread": {"id": "thread-1"}},
            {"turn": {"id": "turn-timeout"}},
            {},
        ]
    )
    monkeypatch.setattr(client, "request", request)
    async def timeout_wait(awaitable, *, timeout):
        awaitable.close()
        raise TimeoutError

    monkeypatch.setattr(
        "app.adapters.codex.app_server.asyncio.wait_for",
        timeout_wait,
    )

    async def run() -> None:
        iterator = client.chat("hello", "thread-1", tmp_path / "project")
        event = await anext(iterator)
        assert event["turnId"] == "turn-timeout"
        with pytest.raises(AppServerError, match="180 秒"):
            await anext(iterator)

    asyncio.run(run())
    assert request.await_args_list[-1].args[0] == "turn/interrupt"
    assert request.await_args_list[-1].args[1]["turnId"] == "turn-timeout"


def test_start_fails_with_actionable_error_when_host_is_missing(tmp_path) -> None:
    binary = tmp_path / "codex"
    binary.touch()
    client = CodexAppServerClient(
        binary,
        tmp_path / "workspace",
        tmp_path / "protocol.log",
        protocol_logging_enabled=False,
    )

    with pytest.raises(Exception, match="codex-code-mode-host"):
        asyncio.run(client.start())


def test_runtime_signature_changes_when_model_configuration_changes(tmp_path) -> None:
    config = tmp_path / "config.toml"
    catalog = tmp_path / "models.json"
    config.write_text(
        'model = "model-a"\nmodel_catalog_json = "models.json"\n',
        encoding="utf-8",
    )
    catalog.write_text('{"models":[{"slug":"model-a"}]}', encoding="utf-8")
    first = codex_runtime_signature(tmp_path)

    config.write_text(
        'model = "model-b"\nmodel_catalog_json = "models.json"\n',
        encoding="utf-8",
    )
    second = codex_runtime_signature(tmp_path)

    assert first != second


def test_runtime_signature_tracks_tool_contract_and_instructions(monkeypatch, tmp_path) -> None:
    client = CodexAppServerClient(
        tmp_path / "codex", tmp_path / "workspace", tmp_path / "protocol.log",
        protocol_logging_enabled=False,
        dynamic_tools=media_dynamic_tool_specs(),
    )
    first = client.runtime_signature()
    assert client.runtime_signature() == first

    client.dynamic_tools = [
        tool for tool in client.dynamic_tools if "drama_canvas" not in tool["name"]
    ]
    missing_canvas = client.runtime_signature()
    assert missing_canvas != first

    client.dynamic_tools[0]["inputSchema"]["description"] = "Updated contract"
    changed_schema = client.runtime_signature()
    assert changed_schema != missing_canvas

    monkeypatch.setattr("app.adapters.codex.app_server.AGENT_INSTRUCTIONS", "New instructions")
    assert client.runtime_signature() != changed_schema


def test_start_restarts_app_server_when_runtime_signature_changes(
    monkeypatch,
    tmp_path,
) -> None:
    binary = tmp_path / "codex.exe"
    binary.touch()
    (tmp_path / "codex-code-mode-host.exe").touch()
    client = CodexAppServerClient(
        binary,
        tmp_path / "workspace",
        tmp_path / "protocol.log",
        protocol_logging_enabled=False,
    )
    client.process = MagicMock(returncode=None)
    client._runtime_signature = "old-runtime"
    monkeypatch.setattr(client, "runtime_signature", lambda: "new-runtime")

    process = MagicMock(returncode=None)
    process.wait = AsyncMock()
    spawn = AsyncMock(return_value=process)
    monkeypatch.setattr(
        "app.adapters.codex.app_server.asyncio.create_subprocess_exec",
        spawn,
    )
    stop = AsyncMock(side_effect=lambda: setattr(client, "process", None))
    monkeypatch.setattr(client, "stop", stop)
    monkeypatch.setattr(client, "_read_stdout", AsyncMock())
    monkeypatch.setattr(client, "_read_stderr", AsyncMock())
    monkeypatch.setattr(client, "notify", AsyncMock())
    monkeypatch.setattr(
        client,
        "request",
        AsyncMock(
            side_effect=[
                {"userAgent": "codex-test"},
                {"account": None, "requiresOpenaiAuth": False},
            ]
        ),
    )

    asyncio.run(client.start())

    stop.assert_awaited_once()
    spawn.assert_awaited_once()
    assert client._runtime_signature == "new-runtime"
