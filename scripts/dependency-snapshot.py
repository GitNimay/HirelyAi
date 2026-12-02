#!/usr/bin/env python3
"""Turn a Component Detection manifest into a GitHub dependency snapshot.

The repo only allows actions owned by GitNimay or created by GitHub, so the
dependency-submission workflow runs Component Detection itself and posts the
snapshot with the dependency submission API.
"""

import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path


def purl(package_url):
    if not isinstance(package_url, dict):
        return ""
    scheme = package_url.get("Scheme")
    pkg_type = package_url.get("Type")
    name = package_url.get("Name")
    if not scheme or not pkg_type or not name:
        return ""
    url = f"{scheme}:{pkg_type}/"
    namespace = package_url.get("Namespace")
    if namespace:
        url += namespace.replace("@", "%40") + "/"
    url += name.replace("@", "%40")
    version = package_url.get("Version")
    if version:
        url += "@" + version
    return url


def relative_location(abs_path, root):
    path = Path(abs_path)
    try:
        loc = path.resolve().relative_to(root).as_posix()
    except ValueError:
        loc = path.as_posix()
    return loc


def snapshot_from_detection(data, correlator, root):
    packages = {}
    for found in data.get("componentsFound") or []:
        component = found.get("component") or {}
        url = purl(component.get("packageUrl"))
        component_id = component.get("id")
        if not url or not component_id:
            continue
        packages[component_id] = {
            "url": url,
            "dev": bool(found.get("isDevelopmentDependency")),
        }

    manifests = {}
    for abs_path, graph in (data.get("dependencyGraphs") or {}).items():
        loc = relative_location(abs_path, root)
        if "node_modules" in loc.split("/"):
            continue
        nodes = graph.get("graph") or {}
        if not nodes:
            continue
        runtime = set(graph.get("dependencies") or [])
        development = set(graph.get("developmentDependencies") or [])
        direct = set(graph.get("explicitlyReferencedComponentIds") or [])
        resolved = {}
        for component_id in nodes:
            package = packages.get(component_id)
            if not package:
                continue
            dependencies = []
            for dependency_id in nodes.get(component_id) or []:
                dependency = packages.get(dependency_id)
                if dependency and dependency["url"] != package["url"]:
                    dependencies.append(dependency["url"])
            if component_id in runtime:
                scope = "runtime"
            elif component_id in development:
                scope = "development"
            elif package["dev"]:
                scope = "development"
            else:
                scope = "runtime"
            entry = {
                "package_url": package["url"],
                "relationship": "direct" if component_id in direct else "indirect",
                "scope": scope,
            }
            if dependencies:
                # One package URL once, in detection order.
                entry["dependencies"] = list(dict.fromkeys(dependencies))
            resolved[package["url"]] = entry
        if resolved:
            manifests[loc] = {
                "name": loc,
                "file": {"source_location": loc},
                "resolved": resolved,
            }

    if not manifests:
        raise SystemExit("component-detection found no dependencies to submit")

    run_id = os.environ.get("GITHUB_RUN_ID", "local")
    return {
        "version": 0,
        "job": {"correlator": correlator, "id": f"{run_id}-{correlator}"},
        "sha": os.environ["GITHUB_SHA"],
        "ref": os.environ["GITHUB_REF"],
        "detector": {
            "name": "Component Detection",
            "version": os.environ.get("CD_VERSION", "9.1.0"),
            "url": "https://github.com/microsoft/component-detection",
        },
        "scanned": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "manifests": manifests,
    }


def main():
    manifest_path, correlator = sys.argv[1], sys.argv[2]
    data = json.loads(Path(manifest_path).read_text())
    root = Path(os.environ.get("GITHUB_WORKSPACE", Path.cwd())).resolve()
    json.dump(snapshot_from_detection(data, correlator, root), sys.stdout)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
