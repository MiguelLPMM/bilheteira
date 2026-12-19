import { describe, expect, it } from "vitest";
import { topicOf } from "./topics";

describe("topicOf", () => {
  it("groups notification kinds into the topics people can turn off", () => {
    expect(topicOf("seat_assigned")).toBe("seats");
    expect(topicOf("seat_removed")).toBe("seats");
    expect(topicOf("swap_proposed")).toBe("swaps");
    expect(topicOf("swap_approval")).toBe("swaps");
    expect(topicOf("swap_rejected")).toBe("swaps");
    expect(topicOf("listed")).toBe("listed");
    expect(topicOf("new_session")).toBe("new_session");
    expect(topicOf("group_invite")).toBe("group_invite");
    expect(topicOf("reminder")).toBe("reminder");
    expect(topicOf("test")).toBeNull();
  });
});
