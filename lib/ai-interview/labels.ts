/** Recommendation labels, apart from the evaluator so the applicant UI can show them without loading it. */
export const RECOMMENDATIONS = {
  strong_hire: "Strong hire",
  hire: "Hire",
  lean_no: "Lean no",
  no_hire: "No hire",
} as const;
export type Recommendation = keyof typeof RECOMMENDATIONS;
