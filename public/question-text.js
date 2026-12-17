window.QuestionText = (() => {
  function render(target, text) {
    let hasEmphasis = false;
    const nodes = text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => {
      if (i % 2 === 0) return document.createTextNode(part);
      hasEmphasis = true;
      const strong = document.createElement('strong');
      strong.textContent = part.slice(2, -2);
      return strong;
    });
    target.replaceChildren(...nodes);
    target.classList.toggle('has-emphasis', hasEmphasis);
  }

  return { render };
})();
