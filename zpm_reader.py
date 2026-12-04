"""Inspect explicitly selected local ZPM projects through temporary copies."""
import json
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory

SEGMENT = re.compile(r"[a-z][a-z0-9_-]{0,47}")
PREDICATE = re.compile(r"[a-z][A-Za-z0-9_]{0,79}")
MAX_COPY_BYTES = 16_000_000


def segment_names(project):
    store = project / ".zpm"
    kb = store / "kb"
    if store.is_symlink() or kb.is_symlink() or not kb.is_dir():
        return []
    names = {path.name for path in kb.iterdir()
             if not path.is_symlink() and path.is_dir() and SEGMENT.fullmatch(path.name)}
    if any(path.is_file() and not path.is_symlink() for path in kb.glob("*.pl")):
        names.add("default")
    return sorted(names, key=lambda name: (name != "default", name))


def list_projects(projects):
    return [{"id": str(index), "name": root.name, "memories": segment_names(root)}
            for index, root in enumerate(projects) if segment_names(root)]


def copy_memory(project, target, names):
    source = project / ".zpm"
    paths = [*sorted((source / "kb").glob("*.pl"))]
    for name in names:
        folder = source / "kb" / name
        paths.extend(sorted(folder.glob("*.pl")))
        paths.append(folder / "journal.wal")
    paths.append(source / "data" / "journal.wal")
    copied_bytes = 0
    for path in paths:
        if path.is_symlink() or path.parent.is_symlink() or not path.is_file():
            continue
        copied_bytes += path.stat().st_size
        if copied_bytes > MAX_COPY_BYTES:
            raise ValueError("This ZPM store exceeds the 16 MB snapshot limit.")
        dest = target / path.relative_to(source)
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, dest)
    kb = target / "kb"
    flat = list(kb.glob("*.pl"))
    if not any(".zpm/kb/default/" in path.read_text(errors="replace") for path in flat):
        for path in (kb / "default").glob("*.pl"):
            shutil.copyfile(path, kb / ("atlas-default-" + path.name))
    data = target / "data"
    data.mkdir(exist_ok=True)
    wal = kb / "default" / "journal.wal"
    if wal.is_file() and not (data / "journal.wal").exists():
        shutil.copyfile(wal, data / "journal.wal")
    (target / "mounts.json").write_text(json.dumps({"version": 1, "mounts": [
        {"name": name, "path": ".zpm/kb/" + name, "scope": "project", "mode": "ro"}
        for name in names if (kb / name).is_dir()
    ]}))


def execute_zpm(binary, folder, memory, command, *args):
    result = subprocess.run([binary, command, *args, "--memory", memory, "--format", "json"],
                            cwd=folder, capture_output=True, text=True, timeout=12, check=True)
    value = json.loads(result.stdout)
    if isinstance(value, list) and len(value) == 1 and isinstance(value[0], str):
        return json.loads(value[0])
    return value


def inspect_memory(project, memory, predicate, binary):
    names = segment_names(project)
    if memory not in names:
        raise ValueError("Choose a listed ZPM memory.")
    with TemporaryDirectory(prefix="atlas-zpm-") as directory:
        folder = Path(directory)
        copy_memory(project, folder / ".zpm", names)
        schema = execute_zpm(binary, folder, memory, "get-knowledge-schema")
        rows = schema.get("predicates", []) if isinstance(schema, dict) else schema
        queries = {
            f"{row['name']}/{row['arity']}": (
                row["name"] + ("(" + ", ".join(f"Value{i+1}" for i in range(row["arity"])) + ")" if row["arity"] else "")
            )
            for row in rows
            if isinstance(row, dict) and PREDICATE.fullmatch(row.get("name", ""))
            and isinstance(row.get("arity"), int) and 0 <= row["arity"] <= 12
            and row.get("type") == "fact"
        }
        result = {"project": project.name, "memory": memory, "schema": schema, "queries": list(queries)}
        if not predicate:
            return result
        if predicate not in queries:
            raise ValueError("Choose a fact predicate listed in the copied schema.")
        goal = queries[predicate]
        solutions = execute_zpm(binary, folder, memory, "query-logic", "--goal", goal)
        if not isinstance(solutions, list):
            raise ValueError("Unexpected ZPM result format.")
        result.update(goal=goal, solutions=solutions[:100], possiblyTruncated=len(solutions) >= 100)
        try:
            result["proof"] = execute_zpm(binary, folder, memory, "explain-why", "--fact", goal, "--max-depth", "4")
        except (ValueError, subprocess.SubprocessError):
            result["proofError"] = "The engine did not provide a proof for this query."
        return result
