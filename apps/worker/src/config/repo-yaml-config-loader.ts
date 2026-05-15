import { ShipguardYamlSchema, ShipguardYamlConfig, mergeYamlWithSettings } from "@shipguard/shared";
import { logger } from "../structured-logger";

export interface RepoYamlConfigLoader {
  loadAndMerge(
    yamlContent: string | null,
    dbSettings: Record<string, unknown>,
    defaults: Record<string, unknown>,
  ): Record<string, unknown>;
}

export class DefaultRepoYamlConfigLoader implements RepoYamlConfigLoader {
  loadAndMerge(
    yamlContent: string | null,
    dbSettings: Record<string, unknown>,
    defaults: Record<string, unknown>,
  ): Record<string, unknown> {
    if (!yamlContent) {
      return { ...defaults, ...dbSettings };
    }

    try {
      const parsed = this.parseYaml(yamlContent);
      const result = ShipguardYamlSchema.safeParse(parsed);

      if (!result.success) {
        logger.warn("ShipguardYaml", "Validation failed", { issues: result.error.issues });
        return { ...defaults, ...dbSettings };
      }

      return mergeYamlWithSettings(result.data, dbSettings, defaults);
    } catch (err) {
      logger.warn("ShipguardYaml", "Parse error, falling back to DB settings", { error: String(err) });
      return { ...defaults, ...dbSettings };
    }
  }

  private parseYaml(content: string): unknown {
    // 先尝试 JSON（用于测试场景）
    try {
      return JSON.parse(content);
    } catch {
      // 回退到基础 YAML 解析
      return this.basicYamlParse(content);
    }
  }

  /** 极简 YAML 解析器 —— 处理 shipguard 配置所需的键值对 */
  private basicYamlParse(content: string): unknown {
    const result: Record<string, unknown> = {};
    const lines = content.split("\n");

    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      if (!line || line.startsWith("#")) continue;

      const trimmed = line.trim();

      // 跳过列表项（risk_paths 由 DB 配置处理）
      if (trimmed.startsWith("- ")) continue;

      const colonIndex = trimmed.indexOf(":");
      if (colonIndex === -1) continue;

      const key = trimmed.substring(0, colonIndex).trim();
      let value: unknown = trimmed.substring(colonIndex + 1).trim();

      // 跳过嵌套对象标记（值为空表示嵌套对象开始）
      if (value === "") continue;

      // 类型转换
      if (value === "true") value = true;
      else if (value === "false") value = false;
      else if (value === "null" || value === "~") value = null;
      else if (/^\d+$/.test(value as string)) value = parseInt(value as string, 10);
      else if (/^\d+\.\d+$/.test(value as string)) value = parseFloat(value as string);
      else {
        // 去除引号
        const str = value as string;
        if ((str.startsWith('"') && str.endsWith('"')) || (str.startsWith("'") && str.endsWith("'"))) {
          value = str.slice(1, -1);
        }
      }

      result[key] = value;
    }

    return result;
  }
}
