import { isLegacyBucket, SCHOOL_MAX_LENGTH } from "./schools.js";

export const OASIS_PROFILE_COLUMNS = [
  "id",
  "user_id",
  "preferred_first_name",
  "last_name",
  "mobile_number",
  "emergency_contact_name",
  "emergency_contact_mobile_number",
  "major",
  "year",
  "age",
  "country",
  "school",
  "food_allergies",
  "prior_hackathon_experience",
  "resume_path",
].join(", ");

export const OASIS_PROFILE_TEXT_FIELDS = {
  preferredFirstName: ["preferred_first_name", 100],
  lastName: ["last_name", 100],
  mobileNumber: ["mobile_number", 40],
  emergencyContactName: ["emergency_contact_name", 150],
  emergencyContactMobileNumber: ["emergency_contact_mobile_number", 40],
  major: ["major", 100],
  year: ["year", 100],
  age: ["age", 100],
  country: ["country", 100],
  school: ["school", SCHOOL_MAX_LENGTH],
  foodAllergies: ["food_allergies", 500],
};

const REQUIRED_PROFILE_FIELDS = [
  ["preferredFirstName", "First name"],
  ["lastName", "Last name"],
  ["mobileNumber", "Mobile number"],
  ["emergencyContactName", "Emergency contact name"],
  ["emergencyContactMobileNumber", "Emergency contact mobile number"],
  ["major", "Major"],
  ["year", "Year"],
  ["age", "Age"],
  ["country", "Country"],
  ["school", "School"],
  ["foodAllergies", "Food allergies or restrictions (enter None if none)"],
  ["experience", "Prior hackathon experience"],
];

export function participantToOasisProfile(participant) {
  return {
    preferredFirstName: participant.preferred_first_name ?? "",
    lastName: participant.last_name ?? "",
    mobileNumber: participant.mobile_number ?? "",
    emergencyContactName: participant.emergency_contact_name ?? "",
    emergencyContactMobileNumber:
      participant.emergency_contact_mobile_number ?? "",
    major: participant.major ?? "",
    year: participant.year ?? "",
    age: participant.age ?? "",
    country: participant.country ?? "",
    school: participant.school ?? "",
    foodAllergies: participant.food_allergies ?? "",
    experience:
      typeof participant.prior_hackathon_experience === "boolean"
        ? participant.prior_hackathon_experience
          ? "yes"
          : "no"
        : "",
    resume: participant.resume_path
      ? { name: participant.resume_path.split("/").pop() }
      : null,
  };
}

export function getOasisProfileMissingFields(profile) {
  const missing = REQUIRED_PROFILE_FIELDS.filter(([key]) => {
    const value = profile?.[key];
    return (
      typeof value !== "string" ||
      value.trim().length === 0 ||
      (key === "school" && isLegacyBucket(value))
    );
  }).map(([, label]) => label);

  if (!profile?.resume?.name) missing.push("Resume");
  return missing;
}
