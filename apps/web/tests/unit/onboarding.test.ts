import { afterEach, describe, expect, it, vi } from "vitest";
import { likelyTimeFormat, onboardingMascot } from "@feito/ui/client/onboarding";

describe("formato de hora sugerido no primeiro acesso", () => {
  afterEach(() => vi.restoreAllMocks());

  it("usa o formato mais comum de cada idioma: só o inglês fica com 12 horas", () => {
    expect(likelyTimeFormat("en")).toBe("12h");
    for (const locale of ["pt-BR", "pt-PT", "es", "fr", "de", "it"] as const) expect(likelyTimeFormat(locale)).toBe("24h");
  });

  it("não segue o relógio do sistema, que no WebKit pode dizer 12 horas para o português", () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({ hourCycle: "h12" } as Intl.ResolvedDateTimeFormatOptions);
    expect(likelyTimeFormat("pt-BR")).toBe("24h");
  });
});

describe("mascote do alto do cartão", () => {
  it("segue a escolha da companhia: com \"Nenhum\" não sobra mascote, mesmo que o avatar seja um", () => {
    expect(onboardingMascot("cozy", "pipoca")).toBe("pipoca");
    expect(onboardingMascot("cozy", "none")).toBeNull();
    expect(onboardingMascot("cozy", "castanha")).toBe("castanha");
  });

  it("não aparece na cara clássica", () => {
    expect(onboardingMascot("classic", "broto")).toBeNull();
  });
});
