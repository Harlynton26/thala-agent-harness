import { useEffect, useState } from "react";
import type { DefinitionsClient } from "./api.js";
import type { DefinitionBundle, DefinitionList, DefinitionPreview } from "../server/definitions.js";
import type { HarnessConfiguration } from "../../dist/src/configuration.js";
export const definitionDraft = (
  configuration: HarnessConfiguration = { agents: [], workflows: [] },
): DefinitionBundle => ({
  format: "thala.definitions",
  schemaVersion: 1,
  id: "my-definitions",
  name: "My definitions",
  version: "1.0.0",
  configuration: structuredClone(configuration),
  teams: [],
});
export function useDefinitions(
  client: DefinitionsClient | undefined,
  connected: boolean,
  configuration: HarnessConfiguration | undefined,
) {
  const [exported, setExported] = useState<{ text: string; filename: string } | null>(null);
  const [form, setForm] = useState<Record<string, string | boolean>>({});
  const [list, setList] = useState<DefinitionList>({ revision: 0, items: [] }),
    [text, setText] = useState(""),
    [preview, setPreview] = useState<DefinitionPreview | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [reviewed, setReviewed] = useState(false);
  useEffect(() => {
    if (!text && configuration) setText(JSON.stringify(definitionDraft(configuration), null, 2));
  }, [configuration, text]);
  useEffect(() => {
    if (!client || !connected) return;
    let active = true;
    void client
      .list()
      .then((v) => {
        if (active) setList(v);
      })
      .catch(() => {
        if (active) setError("Definition library unavailable. Reconnect before saving.");
      });
    return () => {
      active = false;
    };
  }, [client, connected]);
  const edit = (value: string) => {
    setText(value);
    setPreview(null);
    setReviewed(false);
    setNotice("");
  };
  async function action(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch {
      setError(
        "Definition rejected. Check required fields, IDs, criteria, credentials, version conflicts or stale preview. Nothing was started.",
      );
    } finally {
      setBusy(false);
    }
  }
  return {
    exported,
    setExported,
    form,
    setForm,
    client,
    connected,
    list,
    setList,
    text,
    edit,
    preview,
    setPreview,
    error,
    notice,
    setNotice,
    busy,
    reviewed,
    setReviewed,
    action,
  };
}
