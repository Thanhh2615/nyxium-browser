import asyncio
import inspect
import json
import sys
from playwright.async_api import async_playwright


def emit(kind, **payload):
    sys.stdout.write(json.dumps({"type": kind, **payload}, ensure_ascii=False) + "\n")
    sys.stdout.flush()


async def main():
    try:
        request = json.loads(sys.stdin.read())
    except Exception as exc:
        emit("error", message=f"Invalid runner request JSON: {exc}")
        sys.exit(1)

    def log(*args):
        parts = []
        for value in args:
            if isinstance(value, str):
                parts.append(value)
            else:
                parts.append(json.dumps(value, ensure_ascii=False))
        emit("log", message=" ".join(parts))

    try:
        if not request.get("endpoint"):
            raise RuntimeError("No CDP endpoint available for this profile runtime")
        timeout_ms = int(request.get("connectTimeoutMs") or 20000)
        async with async_playwright() as pw:
            loop = asyncio.get_event_loop()
            deadline = loop.time() + timeout_ms / 1000.0
            last_error = None
            browser = None
            while True:
                try:
                    browser = await pw.chromium.connect_over_cdp(request["endpoint"], timeout=8000)
                    break
                except Exception as exc:
                    last_error = exc
                    if loop.time() >= deadline:
                        raise last_error
                    await asyncio.sleep(0.5)

            context = browser.contexts[0] if browser.contexts else await browser.new_context()
            page = context.pages[0] if context.pages else await context.new_page()

            namespace = {"asyncio": asyncio, "__name__": "__nyxium_script__"}
            exec(compile(str(request.get("source") or ""), "<nyxium-script>", "exec"), namespace)
            fn = namespace.get("run") or namespace.get("main")
            if not callable(fn):
                raise RuntimeError("Python script must define async def run(browser, context, page, profile, inputs, credentials, log)")

            kwargs = {
                "browser": browser,
                "context": context,
                "page": page,
                "profile": request.get("profile") or {},
                "inputs": request.get("inputs") or {},
                "credentials": request.get("credentials") or {},
                "secrets": request.get("secrets") or {},
                "log": log,
            }
            params = inspect.signature(fn).parameters
            if any(p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values()):
                call_kwargs = kwargs
            else:
                call_kwargs = {key: value for key, value in kwargs.items() if key in params}
            result = fn(**call_kwargs)
            if inspect.isawaitable(result):
                result = await result
            if result is not None:
                emit("result", data=result)
            emit("done", ok=True)
    except Exception as exc:
        emit("error", message=str(exc))
        sys.exit(1)


if __name__ == "__main__":
    asyncio.run(main())
