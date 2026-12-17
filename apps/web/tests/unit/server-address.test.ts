import { describe, expect, it } from "vitest";
import { serverAddress, serverHost } from "@feito/ui/client/server-address";

describe("server address typed in the connection step", () => {
  it.each([
    ["feito.example.com", "https://feito.example.com"],
    ["  https://feito.example.com/  ", "https://feito.example.com"],
    ["FEITO.Example.com:8443", "https://feito.example.com:8443"],
    ["localhost:3443", "https://localhost:3443"],
  ])("reads %j as %s", (input, origin) => expect(serverAddress(input)).toBe(origin));

  it("refuses http, which neither the apps nor the server cookies accept", () =>
    expect(() => serverAddress("http://feito.example.com")).toThrow("only connects over HTTPS"));

  it.each(["feito.example.com/app", "https://feito.example.com/?x=1", "https://a@feito.example.com", "feito", ""])(
    "refuses %j", (input) => expect(() => serverAddress(input)).toThrow("HTTPS address"));

  it("shows the address without the scheme", () => expect(serverHost("https://feito.example.com:8443")).toBe("feito.example.com:8443"));
});
