import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { teks } from "@/i18n/teks";
import { formatAngka } from "@/lib/format";
import type { ThinkingMode } from "@/services/llmPlaygroundService";

type LlmSettingsPanelProps = {
  thinkingMode: ThinkingMode;
  onThinkingModeChange: (mode: ThinkingMode) => void;
  systemPrompt: string;
  onSystemPromptChange: (value: string) => void;
  maxTokens: number;
  onMaxTokensChange: (value: number) => void;
  temperature: number;
  onTemperatureChange: (value: number) => void;
  topP: number;
  onTopPChange: (value: number) => void;
  topK: number;
  onTopKChange: (value: number) => void;
  presencePenalty: number;
  onPresencePenaltyChange: (value: number) => void;
  showReasoning: boolean;
  onShowReasoningChange: (value: boolean) => void;
  onApplyRecommended: () => void;
};

type ParamSliderProps = {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  digit?: number;
  onChange: (value: number) => void;
};

function ParamSlider({ id, label, value, min, max, step, digit = 2, onChange }: ParamSliderProps) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id} className="text-muted-foreground text-xs font-medium">
          {label}
        </Label>
        <span className="text-xs font-semibold tabular-nums">{formatAngka(value, digit)}</span>
      </div>
      <Slider
        id={id}
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={([next]) => {
          if (typeof next === "number") onChange(next);
        }}
        aria-label={label}
      />
    </div>
  );
}

export function LlmSettingsPanel({
  thinkingMode,
  onThinkingModeChange,
  systemPrompt,
  onSystemPromptChange,
  maxTokens,
  onMaxTokensChange,
  temperature,
  onTemperatureChange,
  topP,
  onTopPChange,
  topK,
  onTopKChange,
  presencePenalty,
  onPresencePenaltyChange,
  showReasoning,
  onShowReasoningChange,
  onApplyRecommended,
}: LlmSettingsPanelProps) {
  const t = teks.playground.pengaturan;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="thinking-mode" className="text-muted-foreground text-xs font-medium">
          {t.thinking}
        </Label>
        <Select
          value={thinkingMode}
          onValueChange={(value) => {
            onThinkingModeChange(value as ThinkingMode);
          }}
        >
          <SelectTrigger id="thinking-mode" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="off">{t.thinkingOff}</SelectItem>
            <SelectItem value="low">{t.thinkingLow}</SelectItem>
            <SelectItem value="high">{t.thinkingHigh}</SelectItem>
            <SelectItem value="xhigh">{t.thinkingXhigh}</SelectItem>
          </SelectContent>
        </Select>
        <p className="text-muted-foreground text-xs">{t.rekomendasiCatatan}</p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="system-prompt" className="text-muted-foreground text-xs font-medium">
          {t.systemPrompt}
        </Label>
        <Textarea
          id="system-prompt"
          value={systemPrompt}
          onChange={(event) => onSystemPromptChange(event.target.value)}
          placeholder={t.systemPromptPlaceholder}
          rows={3}
          className="resize-y"
        />
      </div>

      <div className="grid gap-4">
        <ParamSlider
          id="param-temperature"
          label={t.temperature}
          value={temperature}
          min={0}
          max={2}
          step={0.05}
          onChange={onTemperatureChange}
        />
        <ParamSlider
          id="param-top-p"
          label={t.topP}
          value={topP}
          min={0}
          max={1}
          step={0.05}
          onChange={onTopPChange}
        />
        <ParamSlider
          id="param-presence"
          label={t.presencePenalty}
          value={presencePenalty}
          min={-2}
          max={2}
          step={0.1}
          digit={1}
          onChange={onPresencePenaltyChange}
        />
        <ParamSlider
          id="param-top-k"
          label={t.topK}
          value={topK}
          min={0}
          max={100}
          step={1}
          digit={0}
          onChange={onTopKChange}
        />
        <ParamSlider
          id="param-max-tokens"
          label={t.maxTokens}
          value={maxTokens}
          min={64}
          max={16384}
          step={64}
          digit={0}
          onChange={onMaxTokensChange}
        />
      </div>

      <div className="flex items-center justify-between gap-3 rounded-lg border p-2.5">
        <Label htmlFor="show-reasoning" className="text-xs font-medium">
          {t.tampilkanReasoning}
        </Label>
        <Switch
          id="show-reasoning"
          checked={showReasoning}
          onCheckedChange={onShowReasoningChange}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onApplyRecommended}>
          <RotateCcw className="size-3.5" aria-hidden="true" />
          {t.resetRekomendasi}
        </Button>
        <p className="text-muted-foreground text-[11px]">{t.streamNote}</p>
      </div>
    </div>
  );
}
