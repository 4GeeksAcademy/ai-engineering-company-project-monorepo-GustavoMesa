const highlights = [
  {
    number: "01",
    title: "El fuego como origen",
    text: "Una cocina que celebra el sabor de la brasa y el cuidado de cada preparación.",
  },
  {
    number: "02",
    title: "Hecho para compartir",
    text: "Una mesa abierta para encontrarnos, conversar y disfrutar sin afán.",
  },
  {
    number: "03",
    title: "Un mismo espíritu",
    text: "Nacimos en Medellín y llevamos nuestra manera de reunirnos a nuevos lugares.",
  },
];

export default function ExperienceSection() {
  return (
    <section className="experience-section">
      <div className="experience-heading">
        <div className="section-label section-label-light">
          <span>02</span>
          <span>LO QUE NOS MUEVE</span>
        </div>
        <h2>Más que una comida.<br /><em>Un momento para recordar.</em></h2>
      </div>
      <div className="highlight-grid">
        {highlights.map((item) => (
          <article className="highlight-card" key={item.number}>
            <span className="highlight-number">{item.number}</span>
            <div className="highlight-rule" />
            <h3>{item.title}</h3>
            <p>{item.text}</p>
            <span className="highlight-arrow" aria-hidden="true">↗</span>
          </article>
        ))}
      </div>
    </section>
  );
}