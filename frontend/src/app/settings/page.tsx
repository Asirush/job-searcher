"use client";

import * as React from "react";
import {
  CheckCircle2,
  Cpu,
  DownloadCloud,
  ExternalLink,
  Link2,
  Puzzle,
  RefreshCw,
  Save,
  Unlink,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { api } from "@/lib/api";
import type {
  AppSettings,
  HHStatus,
  OllamaHealthResponse,
} from "@/lib/types";
import { formatDateTime } from "@/lib/utils";

export default function SettingsPage() {
  const [ollama, setOllama] = React.useState<OllamaHealthResponse | null>(null);
  const [settings, setSettings] = React.useState<AppSettings | null>(null);
  const [hhStatus, setHhStatus] = React.useState<HHStatus | null>(null);

  const [fastModel, setFastModel] = React.useState("");
  const [writerModel, setWriterModel] = React.useState("");

  const [checkingOllama, setCheckingOllama] = React.useState(false);
  const [savingModels, setSavingModels] = React.useState(false);
  const [syncingHH, setSyncingHH] = React.useState(false);
  const [importingResume, setImportingResume] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadAll = React.useCallback(async () => {
    setCheckingOllama(true);
    try {
      const [ol, st, hh] = await Promise.all([
        api.getOllamaHealth(),
        api.getSettings(),
        api.getHHStatus(),
      ]);
      setOllama(ol);
      setSettings(st);
      setHhStatus(hh);
      setFastModel(st.ollama_fast_model);
      setWriterModel(st.ollama_writer_model);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load settings");
    } finally {
      setCheckingOllama(false);
    }
  }, []);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveModels = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingModels(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await api.updateSettings({
        ollama_fast_model: fastModel,
        ollama_writer_model: writerModel,
      });
      setSettings(updated);
      setNotice("Saved Ollama model preferences.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save models");
    } finally {
      setSavingModels(false);
    }
  };

  const handleConnectHH = async () => {
    setError(null);
    try {
      const { auth_url } = await api.getHHAuthUrl();
      window.location.href = auth_url;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not start HeadHunter OAuth"
      );
    }
  };

  const handleDisconnectHH = async () => {
    await api.disconnectHH();
    setNotice("Disconnected HeadHunter account.");
    await loadAll();
  };

  const handleSyncNegotiations = async () => {
    setSyncingHH(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.syncHHNegotiations();
      setNotice(
        `Synced ${res.synced_count} HeadHunter applications (${res.created_count} new, ${res.updated_count} updated).`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "HeadHunter sync failed"
      );
    } finally {
      setSyncingHH(false);
    }
  };

  const handleImportResume = async () => {
    setImportingResume(true);
    setError(null);
    setNotice(null);
    try {
      await api.importHHResume();
      setNotice("Imported HeadHunter resume into Master CV.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "HeadHunter resume import failed"
      );
    } finally {
      setImportingResume(false);
    }
  };

  const availableModels = ollama?.models.map((m) => m.name) || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Configure local host Ollama models, HeadHunter OAuth2 integration, and the browser clipper.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {/* Host Ollama Card */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Cpu className="h-4 w-4" />
              Host Ollama Connection (Zero External Cloud AI)
            </CardTitle>
            <CardDescription>
              Connects to your existing Ollama daemon on the host machine via{" "}
              <code className="rounded bg-muted px-1 py-0.5 text-xs">
                {ollama?.base_url || settings?.ollama_base_url}
              </code>
              .
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={loadAll}
            disabled={checkingOllama}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${checkingOllama ? "animate-spin" : ""}`}
            />
            Test Connection
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          {ollama && (
            <div
              className={`rounded-lg border p-3 text-sm ${
                ollama.connected
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : "border-rose-200 bg-rose-50 text-rose-900"
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {ollama.connected ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Connected — {ollama.models.length} local model
                    {ollama.models.length === 1 ? "" : "s"} detected
                  </>
                ) : (
                  <>
                    <XCircle className="h-4 w-4 text-rose-600" />
                    Could not reach host Ollama
                  </>
                )}
              </div>
              {ollama.error && (
                <p className="mt-1 text-xs opacity-90">{ollama.error}</p>
              )}
              {ollama.actionable_hint && (
                <p className="mt-1.5 text-xs font-medium">
                  Fix: {ollama.actionable_hint}
                </p>
              )}
            </div>
          )}

          <form
            onSubmit={handleSaveModels}
            className="grid grid-cols-1 gap-4 md:grid-cols-2"
          >
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">
                Fast Model (JD Analysis &amp; LinkedIn Extraction)
              </label>
              {availableModels.length > 0 ? (
                <Select
                  value={fastModel}
                  onChange={(e) => setFastModel(e.target.value)}
                >
                  {!availableModels.includes(fastModel) && fastModel && (
                    <option value={fastModel}>{fastModel} (not pulled)</option>
                  )}
                  {availableModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  value={fastModel}
                  onChange={(e) => setFastModel(e.target.value)}
                  placeholder="llama3.2:latest"
                />
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">
                Writer Model (CV Tailoring &amp; Cover Letter)
              </label>
              {availableModels.length > 0 ? (
                <Select
                  value={writerModel}
                  onChange={(e) => setWriterModel(e.target.value)}
                >
                  {!availableModels.includes(writerModel) && writerModel && (
                    <option value={writerModel}>
                      {writerModel} (not pulled)
                    </option>
                  )}
                  {availableModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  value={writerModel}
                  onChange={(e) => setWriterModel(e.target.value)}
                  placeholder="qwen2.5:14b"
                />
              )}
            </div>

            <div className="md:col-span-2">
              <Button type="submit" size="sm" disabled={savingModels}>
                <Save className="h-3.5 w-3.5" />
                {savingModels ? "Saving..." : "Save Model Selection"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* HeadHunter OAuth2 Card */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Link2 className="h-4 w-4" />
                HeadHunter (hh.ru / hh.kz) Official OAuth2
              </CardTitle>
              <CardDescription>
                Sync your applications/negotiations, import vacancies by URL, and pull your resume into Master CV.
              </CardDescription>
            </div>
            <Badge variant={hhStatus?.connected ? "success" : "secondary"}>
              {hhStatus?.connected ? "Connected" : "Not connected"}
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="text-xs text-muted-foreground">
            <div>
              Configured credentials:{" "}
              <strong>{hhStatus?.configured ? "Yes" : "No (set HH_CLIENT_ID & HH_CLIENT_SECRET in .env)"}</strong>
            </div>
            <div>
              User-Agent:{" "}
              <code className="rounded bg-muted px-1 py-0.5">
                {hhStatus?.hh_user_agent || settings?.hh_user_agent}
              </code>
            </div>
            {hhStatus?.expires_at && (
              <div>
                Token expires: {formatDateTime(hhStatus.expires_at)} (auto-refreshes)
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {!hhStatus?.connected ? (
              <Button
                size="sm"
                onClick={handleConnectHH}
                disabled={!hhStatus?.configured}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Connect HeadHunter
              </Button>
            ) : (
              <>
                <Button
                  size="sm"
                  onClick={handleSyncNegotiations}
                  disabled={syncingHH}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${syncingHH ? "animate-spin" : ""}`}
                  />
                  {syncingHH ? "Syncing..." : "Sync Applications (/negotiations)"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleImportResume}
                  disabled={importingResume}
                >
                  <DownloadCloud className="h-3.5 w-3.5" />
                  {importingResume ? "Importing..." : "Import Resume (/resumes/mine)"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleDisconnectHH}
                  className="text-rose-600 hover:text-rose-700"
                >
                  <Unlink className="h-3.5 w-3.5" />
                  Disconnect
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Browser Clipper Extension */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Puzzle className="h-4 w-4" />
            Browser Clipper Extension (LinkedIn / hh / Any Job Site)
          </CardTitle>
          <CardDescription>
            Ban-free Manifest V3 extension located in the repository&apos;s{" "}
            <code className="rounded bg-muted px-1 py-0.5 text-xs">
              extension/
            </code>{" "}
            folder.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 text-sm md:grid-cols-2">
          <div className="rounded-lg border p-3.5">
            <div className="font-semibold">Chrome / Edge / Brave</div>
            <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
              <li>Open <code>chrome://extensions</code></li>
              <li>Enable <strong>Developer mode</strong></li>
              <li>Click <strong>Load unpacked</strong> and select <code>extension/</code></li>
              <li>Open any LinkedIn or hh job posting and click the JobVault Clipper icon</li>
            </ol>
          </div>
          <div className="rounded-lg border p-3.5">
            <div className="font-semibold">Firefox</div>
            <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
              <li>Open <code>about:debugging#/runtime/this-firefox</code></li>
              <li>Click <strong>Load Temporary Add-on...</strong></li>
              <li>Select <code>extension/manifest.json</code></li>
              <li>Posts directly to <code>http://localhost:8000/api/v1/ingest</code></li>
            </ol>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
