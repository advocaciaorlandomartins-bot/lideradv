"use client";

import { useState } from "react";
import ConfigForm from "./config-form";
import MensagensSection from "./mensagens-section";
import AgentesIaSection from "./agentes-ia-section";
import FeriadosTab from "./feriados-tab";
import PrazosInssTab from "./prazos-inss-tab";
import {
  CogIcon,
  BellIcon,
  PauseCircleIcon,
  CalendarIcon,
  ClipboardListIcon,
} from "@/components/icons";
import type { EscritorioConfig } from "@/lib/escritorio-db";
import type { MensagensConfig } from "@/config/mensagens";
import type { Feriado } from "@/lib/feriados-db";
import type { ConfigPrazoInss } from "@/lib/prazos-inss-db";

type Tab = "escritorio" | "mensagens" | "agentes" | "feriados" | "prazos_inss";

interface TabMeta {
  key: Tab;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface Props {
  config: EscritorioConfig;
  mensagensConfig: MensagensConfig;
  agentesAtivos: boolean;
  feriados: Feriado[];
  configPrazosInss: ConfigPrazoInss[];
}

const TABS: TabMeta[] = [
  {
    key: "escritorio",
    label: "Escritório",
    description: "Dados do escritório e documentos",
    icon: CogIcon,
  },
  {
    key: "mensagens",
    label: "Mensagens Automáticas",
    description: "Templates e intervalos de WhatsApp",
    icon: BellIcon,
  },
  {
    key: "agentes",
    label: "Agentes de IA",
    description: "Interruptor de emergência",
    icon: PauseCircleIcon,
  },
  {
    key: "feriados",
    label: "Feriados",
    description: "Feriados locais (estadual/municipal)",
    icon: CalendarIcon,
  },
  {
    key: "prazos_inss",
    label: "Prazos do INSS",
    description: "Dias e contagem padrão por tipo de requerimento",
    icon: ClipboardListIcon,
  },
];

export default function ConfigTabs({
  config,
  mensagensConfig,
  agentesAtivos,
  feriados,
  configPrazosInss,
}: Props) {
  const [tab, setTab] = useState<Tab>("escritorio");

  const activeMeta = TABS.find((t) => t.key === tab)!;
  const ActiveIcon = activeMeta.icon;

  return (
    <div className="space-y-4">
      {/* ── Tab cards ─────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {TABS.map((t) => {
          const active = tab === t.key;
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex items-center gap-3 rounded-xl border-2 px-4 py-3 text-left transition-all duration-150 cursor-pointer ${
                active
                  ? "border-primary bg-primary/5 shadow-sm"
                  : "border-border bg-white hover:border-primary/40 hover:bg-slate-50"
              }`}
            >
              <div
                className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg ${active ? "bg-primary/10" : "bg-slate-100"}`}
              >
                <Icon
                  className={`h-5 w-5 ${active ? "text-primary" : "text-muted"}`}
                />
              </div>
              <div className="min-w-0">
                <p
                  className={`font-body text-sm font-semibold ${active ? "text-primary" : "text-fg"}`}
                >
                  {t.label}
                </p>
                <p className="font-body text-xs text-muted">{t.description}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* ── Panel ─────────────────────────────────────────────────── */}
      <div className="overflow-hidden rounded-xl border border-border bg-white shadow-sm">
        {/* Panel header */}
        <div className="flex items-center gap-3 border-b border-border bg-slate-50 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10">
            <ActiveIcon className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h2 className="font-heading text-sm font-bold text-fg">
              {activeMeta.label}
            </h2>
            <p className="font-body text-xs text-muted">
              {activeMeta.description}
            </p>
          </div>
        </div>

        {/* Panel body */}
        <div className="p-5">
          {tab === "escritorio" && (
            <div className="max-w-3xl">
              <ConfigForm config={config} />
            </div>
          )}
          {tab === "mensagens" && (
            <MensagensSection initialConfig={mensagensConfig} />
          )}
          {tab === "agentes" && (
            <AgentesIaSection ativoInicial={agentesAtivos} />
          )}
          {tab === "feriados" && <FeriadosTab feriados={feriados} />}
          {tab === "prazos_inss" && <PrazosInssTab config={configPrazosInss} />}
        </div>
      </div>
    </div>
  );
}
