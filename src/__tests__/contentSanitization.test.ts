import { sanitizeText } from "../utils/quizValidation";
import { describe, it, expect } from "vitest";
import {
  sanitizeForDisplay,
  sanitizeArrayForDisplay,
  sanitizeQuizResults,
} from "../utils/contentSanitization";

describe("contentSanitization", () => {
  describe("sanitizeForDisplay", () => {
    it("should return empty string for null or undefined", () => {
      expect(sanitizeForDisplay(null as any)).toBe("");
      expect(sanitizeForDisplay(undefined as any)).toBe("");
      expect(sanitizeForDisplay("")).toBe("");
    });

    it("should remove script tags", () => {
      expect(sanitizeForDisplay("Hello <script>alert('xss')</script>World")).toBe("Hello World");
    });

    it("should remove HTML tags", () => {
      expect(sanitizeForDisplay("<b>Bold</b> <i>Italic</i>")).toBe("Bold Italic");
    });

    it("retains comparisons and decodes entities as text", () => {
      expect(sanitizeForDisplay("A < B and B > C & D")).toBe("A < B and B > C & D");
      expect(sanitizeForDisplay("This &#x27;is&#x27; a &quot;quote&quot;")).toBe(`This 'is' a "quote"`);
    });

    it("drops non-content subtrees, including unclosed scripts", () => {
      expect(sanitizeForDisplay("<style>hidden</style><b>keep</b><ScRiPt>hidden")).toBe("keep");
      expect(sanitizeForDisplay("<svg><text>hidden</text></svg>visible")).toBe("visible");
    });

    it("encodes quiz input once when it passes through both validators", () => {
      const text = sanitizeText("<b>A &amp; B</b> < 5<script>hidden</script>");
      expect(text).toBe("A &amp; B &lt; 5");
      expect(sanitizeText(text)).toBe(text);
    });
  });

  describe("sanitizeArrayForDisplay", () => {
    it("should sanitize an array of strings", () => {
      expect(
        sanitizeArrayForDisplay(["<script>alert('xss')</script>Bad", "<b>Good</b>"])
      ).toEqual(["Bad", "Good"]);
    });

    it("should return empty array for invalid input", () => {
      expect(sanitizeArrayForDisplay(null as any)).toEqual([]);
      expect(sanitizeArrayForDisplay(undefined as any)).toEqual([]);
      expect(sanitizeArrayForDisplay("string" as any)).toEqual([]);
    });
  });

  describe("sanitizeQuizResults", () => {
    it("should sanitize the recommendations and text fields in a quiz result", () => {
      const mockResult = {
        recommendations: [
          {
            title: "<b>Awesome Board</b>",
            description: "Great <script>alert(1)</script>board",
            suitableFor: "Beginners &amp; pros",
            keyFeatures: ["<b>Feature 1</b>", "<script>bad</script>Feature 2"],
            price: 100
          }
        ],
        personalizedAdvice: "Take care of <b>yourself</b>",
        skillDevelopment: "Learn to <script>jump()</script>jump",
        locationConsiderations: "Good for <i>snow</i>",
        otherField: "should be untouched <script>"
      };

      const sanitized = sanitizeQuizResults(mockResult);

      expect(sanitized.recommendations[0].title).toBe("Awesome Board");
      expect(sanitized.recommendations[0].description).toBe("Great board");
      expect(sanitized.recommendations[0].suitableFor).toBe("Beginners & pros");
      expect(sanitized.recommendations[0].keyFeatures).toEqual(["Feature 1", "Feature 2"]);
      expect(sanitized.recommendations[0].price).toBe(100);
      
      expect(sanitized.personalizedAdvice).toBe("Take care of yourself");
      expect(sanitized.skillDevelopment).toBe("Learn to jump");
      expect(sanitized.locationConsiderations).toBe("Good for snow");
      
      // Fields not explicitly sanitized remain the same
      expect(sanitized.otherField).toBe("should be untouched <script>");
    });

    it("should handle empty or null results gracefully", () => {
      expect(sanitizeQuizResults(null)).toBeNull();
      expect(sanitizeQuizResults(undefined)).toBeUndefined();
    });
  });
});
