import { ArrowDown, ArrowUp, X } from "lucide-react";
import { chooseFile } from "../api";
import { newAction, newObsCommand, type Action, type MediaKey, type ObsCommand } from "../config";
import { useDeck } from "../DeckContext";
import { t } from "../i18n";
import { ActionIcon } from "./ActionIcon";
import { ActionPicker } from "./ActionPicker";
import { HotkeyInput } from "./HotkeyInput";
import { SuggestInput } from "./SuggestInput";

/** Lista de acciones que se ejecutan en orden. */
export function ActionList({
  title,
  actions,
  onChange,
}: {
  title: string;
  actions: Action[];
  onChange: (actions: Action[]) => void;
}) {
  const replace = (index: number, action: Action) => onChange(actions.with(index, action));
  const swap = (a: number, b: number) => onChange(actions.with(a, actions[b]).with(b, actions[a]));

  return (
    <div className="actions" role="group" aria-label={title}>
      {actions.map((action, index) => (
        <div className="action" key={index}>
          <div className="row">
            <span className="badge">
              <ActionIcon type={action.type} />
            </span>
            <b className="grow">{t.actions.types[action.type]}</b>
            {actions.length > 1 && (
              <>
                <button
                  type="button"
                  className="quiet icon-button"
                  aria-label={t.actions.moveUp}
                  title={t.actions.moveUp}
                  disabled={index === 0}
                  onClick={() => swap(index, index - 1)}
                >
                  <ArrowUp size={16} />
                </button>
                <button
                  type="button"
                  className="quiet icon-button"
                  aria-label={t.actions.moveDown}
                  title={t.actions.moveDown}
                  disabled={index === actions.length - 1}
                  onClick={() => swap(index, index + 1)}
                >
                  <ArrowDown size={16} />
                </button>
              </>
            )}
            <button
              type="button"
              className="quiet icon-button"
              aria-label={t.actions.remove}
              title={t.actions.remove}
              onClick={() => onChange(actions.toSpliced(index, 1))}
            >
              <X size={16} />
            </button>
          </div>
          <ActionFields action={action} onChange={(next) => replace(index, next)} />
        </div>
      ))}
      <ActionPicker
        label={`${title}: ${t.actions.add}`}
        onPick={(type) => onChange([...actions, newAction(type)])}
      />
    </div>
  );
}

function ActionFields({
  action,
  onChange,
}: {
  action: Action;
  onChange: (action: Action) => void;
}) {
  const { profiles, profile, obs, plugins } = useDeck();
  switch (action.type) {
    case "hotkey":
      return <HotkeyInput keys={action.keys} onChange={(keys) => onChange({ ...action, keys })} />;
    case "media":
      return (
        <select
          aria-label={t.actions.types.media}
          value={action.key}
          onChange={(event) => onChange({ ...action, key: event.target.value as MediaKey })}
        >
          {Object.entries(t.actions.mediaKeys).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      );
    case "text":
      return (
        <textarea
          aria-label={t.actions.textPlaceholder}
          placeholder={t.actions.textPlaceholder}
          rows={3}
          value={action.text}
          onChange={(event) => onChange({ ...action, text: event.target.value })}
        />
      );
    case "open":
      return (
        <>
          <div className="row">
            <input
              className="grow"
              aria-label={t.actions.target}
              placeholder={t.actions.target}
              value={action.target}
              onChange={(event) => onChange({ ...action, target: event.target.value })}
            />
            <button
              type="button"
              onClick={async () => {
                const target = await chooseFile();
                if (target) onChange({ ...action, target });
              }}
            >
              {t.actions.browse}
            </button>
          </div>
          <input
            aria-label={t.actions.arguments}
            placeholder={t.actions.arguments}
            value={action.arguments}
            onChange={(event) => onChange({ ...action, arguments: event.target.value })}
          />
          <p className="muted">{t.actions.openHelp}</p>
        </>
      );
    case "volume":
      return (
        <label className="row">
          <NumberInput
            label={t.actions.types.volume}
            min={-100}
            max={100}
            value={action.change}
            onChange={(change) => onChange({ ...action, change })}
          />
          {t.actions.percent}
        </label>
      );
    case "delay":
      return (
        <label className="row">
          <NumberInput
            label={t.actions.types.delay}
            min={0}
            max={60000}
            value={action.ms}
            onChange={(ms) => onChange({ ...action, ms })}
          />
          {t.actions.milliseconds}
        </label>
      );
    case "page":
    case "profile": {
      const isPage = action.type === "page";
      const placeholder = isPage ? t.actions.choosePage : t.actions.chooseProfile;
      return (
        <select
          aria-label={placeholder}
          value={action.id}
          onChange={(event) => onChange({ ...action, id: event.target.value })}
        >
          <option value="">{placeholder}</option>
          {(isPage ? profile.pages : profiles).map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      );
    }
    case "back":
    case "toggleMicrophone":
      return null;
    case "http":
      return (
        <>
          <div className="row">
            <select
              aria-label={t.actions.method}
              value={action.method}
              onChange={(event) => onChange({ ...action, method: event.target.value })}
            >
              {["GET", "POST", "PUT", "DELETE"].map((method) => (
                <option key={method}>{method}</option>
              ))}
            </select>
            <input
              className="grow"
              aria-label={t.actions.url}
              placeholder={t.actions.url}
              value={action.url}
              onChange={(event) => onChange({ ...action, url: event.target.value })}
            />
          </div>
          <textarea
            aria-label={t.actions.body}
            placeholder={t.actions.body}
            rows={2}
            value={action.body}
            onChange={(event) => onChange({ ...action, body: event.target.value })}
          />
          <p className="muted">{t.actions.httpHelp}</p>
        </>
      );
    case "homeAssistant":
      return (
        <>
          <input
            aria-label={t.actions.service}
            placeholder={t.actions.service}
            value={action.service}
            onChange={(event) => onChange({ ...action, service: event.target.value })}
          />
          <input
            aria-label={t.actions.entity}
            placeholder={t.actions.entity}
            value={action.entity}
            onChange={(event) => onChange({ ...action, entity: event.target.value })}
          />
        </>
      );
    case "plugin": {
      if (plugins.plugins.length === 0) return <p className="muted">{t.actions.noPlugins}</p>;
      const manifest = plugins.plugins.find((p) => p.manifest.id === action.plugin)?.manifest;
      const chosen = manifest?.actions.find(({ id }) => id === action.action);
      return (
        <>
          <select
            aria-label={t.actions.choosePlugin}
            value={chosen ? `${action.plugin}/${action.action}` : ""}
            onChange={(event) => {
              const [plugin, id] = event.target.value.split("/");
              onChange({ ...action, plugin, action: id, values: {} });
            }}
          >
            <option value="" disabled>
              {t.actions.choosePlugin}
            </option>
            {plugins.plugins.map(({ manifest }) => (
              <optgroup key={manifest.id} label={manifest.name}>
                {manifest.actions.map(({ id, name }) => (
                  <option key={id} value={`${manifest.id}/${id}`}>
                    {name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {chosen?.fields.map(({ key, label, default: initial }) => (
            <input
              key={key}
              aria-label={label}
              placeholder={initial ? `${label}: ${initial}` : label}
              value={action.values[key] ?? ""}
              onChange={(event) =>
                onChange({ ...action, values: { ...action.values, [key]: event.target.value } })
              }
            />
          ))}
        </>
      );
    }
    case "obs": {
      const { request } = action;
      const set = (request: ObsCommand) => onChange({ ...action, request });
      return (
        <>
          <select
            aria-label={t.actions.types.obs}
            value={request.command}
            onChange={(event) => set(newObsCommand(event.target.value as ObsCommand["command"]))}
          >
            {Object.entries(t.obs.commands).map(([command, name]) => (
              <option key={command} value={command}>
                {name}
              </option>
            ))}
          </select>
          {request.command === "scene" && (
            <SuggestInput
              label={t.obs.scene}
              options={obs.scenes}
              value={request.name}
              onChange={(name) => set({ ...request, name })}
            />
          )}
          {request.command === "toggleMute" && (
            <SuggestInput
              label={t.obs.input}
              options={obs.inputs}
              value={request.input}
              onChange={(input) => set({ ...request, input })}
            />
          )}
        </>
      );
    }
  }
}

/** Número entero dentro de un rango. Rust no acepta decimales ni valores vacíos. */
export function NumberInput({
  label,
  min,
  max,
  value,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <input
      type="number"
      aria-label={label}
      min={min}
      max={max}
      value={value}
      onChange={(event) => {
        const next = Math.round(Number(event.target.value));
        onChange(Math.min(max, Math.max(min, Number.isFinite(next) ? next : 0)));
      }}
    />
  );
}
