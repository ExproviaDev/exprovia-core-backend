/**
 * The CV rules of every careers application form. In code, not in the database, so nobody can loosen
 * them by mistake: a CV is always required, at most 5 MB, and a PDF or a Word file.
 */
export const CAREER_CV = {
  required: true,
  maxBytes: 5 * 1024 * 1024,
  types: ['pdf', 'doc', 'docx'],
} as const;
