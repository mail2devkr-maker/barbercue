"use client";

import { useEffect, useState } from "react";
import type { ChatGptConnectorStatusDto } from "@barbercue/shared";
import { ApiError, apiFetch } from "../../../../../lib/api";
import { Button } from "../../../../../components/ui/Button";
import styles from "../admin.module.css";

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "Not used yet";

export default function ChatGptConnectorPage() {
  const [data, setData] = useState<ChatGptConnectorStatusDto | null>(null);
  const [off, setOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<ChatGptConnectorStatusDto>("admin/chatgpt")
      .then((next) => active && setData(next))
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 404) setOff(true);
        else setError(err instanceof ApiError ? err.message : "Could not load the ChatGPT connection.");
      });
    return () => {
      active = false;
    };
  }, []);

  async function disconnect(id: string) {
    if (!window.confirm("Disconnect ChatGPT? It stops reading FastQue reports straight away.")) return;
    setWorking(true);
    setError(null);
    try {
      await apiFetch(`admin/chatgpt/connections/${id}`, { method: "DELETE" });
      setData((d) => d && { ...d, connections: d.connections.filter((c) => c.id !== id) });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not disconnect.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Settings</p>
          <h1>ChatGPT connection</h1>
          <p>Ask ChatGPT about FastQue reports. It can only read, and never sees customer names, phones or emails.</p>
        </div>
      </header>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {off && <p className={styles.empty}>The ChatGPT connection is not set up on this server yet.</p>}
      {data && (
        <>
          <section className={styles.section}>
            <div className={styles.sectionHeader}><h2>MCP server URL</h2></div>
            <p>In ChatGPT, open Plugins, choose the plus button, then Add custom MCP server. Use this address:</p>
            <p><code style={{ overflowWrap: "anywhere" }}>{data.serverUrl}</code></p>
          </section>
          <section className={styles.section}>
            <div className={styles.sectionHeader}><h2>Active connections</h2><span>{data.connections.length}</span></div>
            {data.connections.length === 0 ? (
              <p className={styles.empty}>No ChatGPT account is connected.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table>
                  <thead><tr><th>Approved by</th><th>Connected</th><th>Last used</th><th>Action</th></tr></thead>
                  <tbody>
                    {data.connections.map((c) => (
                      <tr key={c.id}>
                        <td><strong>{c.approvedBy ?? "No email"}</strong></td>
                        <td>{when(c.createdAt)}</td>
                        <td>{when(c.lastUsedAt)}</td>
                        <td><Button variant="outline" disabled={working} onClick={() => void disconnect(c.id)}>Disconnect</Button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
