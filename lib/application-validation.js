// Pure validation for the /apply form. No framework or network code here, so it
// can be unit-tested with `node --test`.

import { isLegacyBucket, SCHOOL_MAX_LENGTH } from "./schools.js";

export const MAX_RESUME_BYTES = 4 * 1024 * 1024; // Vercel caps request bodies at 4.5 MB.
export const SCHOOL_BUCKET_MESSAGE = "Enter the name of your school.";
export const RESUME_CONTENT_TYPES = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

const RESUME_TYPES = {
  pdf: [RESUME_CONTENT_TYPES.pdf],
  doc: [RESUME_CONTENT_TYPES.doc],
  docx: [RESUME_CONTENT_TYPES.docx],
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// form field name -> [database column, max length, required]
const TEXT_FIELDS = {
  preferredFirstName: ["preferred_first_name", 100, true],
  lastName: ["last_name", 100, true],
  email: ["email", 254, true],
  // ask after admission, restore in post-admission portal
  // mobileNumber: ["mobile_number", 40, true],
  // ask after admission, restore in post-admission portal
  // emergencyContactName: ["emergency_contact_name", 150, true],
  // ask after admission, restore in post-admission portal
  // emergencyContactMobileNumber: ["emergency_contact_mobile_number", 40, true],
  major: ["major", 100, true],
  year: ["year", 100, true],
  // ask after admission, restore in post-admission portal
  // age: ["age", 100, true],
  country: ["country", 100, true],
  school: ["school", SCHOOL_MAX_LENGTH, true],
  // ask after admission, restore in post-admission portal
  // "food-allergies": ["food_allergies", 500, false],
};

const RESUME_REQUIRED = true;

export function getResumeExtension(file) {
  const name = typeof file?.name === "string" ? file.name : "";
  const ext = name.includes(".") ? name.split(".").pop().toLowerCase() : "";
  return Object.hasOwn(RESUME_TYPES, ext) ? ext : null;
}

export function validateResume(file, { required = RESUME_REQUIRED } = {}) {
  const isFile =
    typeof file === "object" &&
    file !== null &&
    typeof file.arrayBuffer === "function";
  const errors = {};

  if (!isFile || file.size === 0) {
    if (required) errors.resume = "Please upload your resume.";
    return { ok: !required, file: null, errors };
  }

  const extension = getResumeExtension(file);
  if (!extension) {
    errors.resume = "Resume must be a PDF, DOC, or DOCX file.";
  } else if (file.size > MAX_RESUME_BYTES) {
    errors.resume = "Resume must be 4 MB or smaller.";
  } else if (file.type && !RESUME_TYPES[extension].includes(file.type)) {
    errors.resume = "That file's type doesn't match its extension.";
  }

  return Object.keys(errors).length > 0
    ? { ok: false, file: null, errors }
    : { ok: true, file, extension, errors: {} };
}

/**
 * @param {FormData} formData
 * @returns {{ ok: true, row: object, resume: File } | { ok: false, errors: Record<string, string> }}
 */
export function validateApplication(formData) {
  const errors = {};
  const row = {};

  for (const [field, [column, maxLength, required]] of Object.entries(TEXT_FIELDS)) {
    const value = formData.get(field);
    const text = typeof value === "string" ? value.trim() : "";

    if (!text) {
      if (required) {
        errors[field] = "This field is required.";
      } else {
        row[column] = null;
      }
    } else if (text.length > maxLength) {
      errors[field] = `Must be ${maxLength} characters or fewer.`;
    } else {
      row[column] = text;
    }
  }

  if (isLegacyBucket(row.school)) {
    errors.school = SCHOOL_BUCKET_MESSAGE;
  }

  if (row.email) {
    row.email = row.email.toLowerCase();
    if (!EMAIL_PATTERN.test(row.email)) {
      errors.email = "Enter a valid email address.";
    }
  }

  if (formData.get("waiver") !== "on") {
    errors.waiver = "You must accept the waiver to apply.";
  } else {
    row.waiver_accepted = true;
  }

  const experience = formData.get("experience");
  if (experience !== "yes" && experience !== "no") {
    errors.experience = "Please choose yes or no.";
  } else {
    row.prior_hackathon_experience = experience === "yes";
  }

  const resumeResult = validateResume(formData.get("resume"));
  Object.assign(errors, resumeResult.errors);

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, row, resume: resumeResult.file };
}
