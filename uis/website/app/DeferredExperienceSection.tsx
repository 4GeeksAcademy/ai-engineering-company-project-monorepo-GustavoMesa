"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

const ExperienceSection = dynamic(() => import("./ExperienceSection"), {
  ssr: false,
  loading: () => <div className="experience-loading" aria-hidden="true" />,
});

export default function DeferredExperienceSection() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const [shouldLoad, setShouldLoad] = useState(false);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    if (!("IntersectionObserver" in window)) {
      setShouldLoad(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(section);

    return () => observer.disconnect();
  }, []);

  return (
    <div id="experiencia" ref={sectionRef} aria-busy={!shouldLoad}>
      {shouldLoad ? <ExperienceSection /> : <div className="experience-loading" aria-hidden="true" />}
    </div>
  );
}