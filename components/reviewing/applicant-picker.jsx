"use client";

import { useEffect, useMemo, useState } from "react";
import {
  applicantDisplayName,
  sortApplicantsByDisplayName,
} from "../../lib/review-applications";

export default function ApplicantPicker({
  applications,
  selectedId,
  onSelect,
  disabled = false,
}) {
  const selected = applications.find(
    (application) => application.id === selectedId,
  );
  const selectedName = selected ? applicantDisplayName(selected) : "";
  const [query, setQuery] = useState(selectedName);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const filteredApplications = useMemo(() => {
    const searchTerm = query.trim().toLocaleLowerCase();
    return sortApplicantsByDisplayName(applications).filter((application) =>
      applicantDisplayName(application)
        .toLocaleLowerCase()
        .includes(searchTerm),
    );
  }, [applications, query]);

  useEffect(() => {
    setQuery(selectedName);
    setActiveIndex(0);
  }, [selectedName]);

  function choose(application) {
    onSelect(application.id);
    setQuery(applicantDisplayName(application));
    setIsOpen(false);
    setActiveIndex(0);
  }

  function handleKeyDown(event) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((index) =>
        isOpen
          ? Math.min(index + 1, filteredApplications.length - 1)
          : 0,
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((index) =>
        isOpen
          ? Math.max(index - 1, 0)
          : Math.max(filteredApplications.length - 1, 0),
      );
    } else if (
      event.key === "Enter" &&
      isOpen &&
      filteredApplications[activeIndex]
    ) {
      event.preventDefault();
      choose(filteredApplications[activeIndex]);
    } else if (event.key === "Escape") {
      setIsOpen(false);
      setQuery(selectedName);
    }
  }

  return (
    <div
      className="applicant-picker"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setIsOpen(false);
          setQuery(selectedName);
        }
      }}
    >
      <label className="applicant-picker-label" htmlFor="review-applicant-search">
        Applicant
      </label>
      <div className="applicant-picker-control">
        <input
          id="review-applicant-search"
          className="applicant-picker-input"
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls="review-applicant-options"
          aria-activedescendant={
            isOpen && filteredApplications[activeIndex]
              ? `review-applicant-option-${activeIndex}`
              : undefined
          }
          autoComplete="off"
          disabled={disabled}
          placeholder={disabled ? "No applicants" : "Search applicants"}
          value={query}
          onFocus={(event) => {
            event.currentTarget.select();
            setQuery("");
            setActiveIndex(0);
            setIsOpen(true);
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
            setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
        />
        {isOpen && !disabled && (
          <div
            id="review-applicant-options"
            className="applicant-picker-options"
            role="listbox"
            aria-label="Applicants sorted by first and last name"
          >
            {filteredApplications.length > 0 ? (
              filteredApplications.map((application, index) => (
                <button
                  id={`review-applicant-option-${index}`}
                  key={application.id}
                  type="button"
                  role="option"
                  aria-selected={application.id === selectedId}
                  className="applicant-picker-option"
                  data-active={index === activeIndex}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => choose(application)}
                >
                  {applicantDisplayName(application)}
                </button>
              ))
            ) : (
              <p className="applicant-picker-no-matches" role="status">
                No applicants match that search.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
