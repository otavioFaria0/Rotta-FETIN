if (!localStorage.getItem("Tema")) localStorage.setItem("Tema", "Claro");

function alternarTema() {
    const temaAtual = localStorage.getItem("Tema");
    const novoTema = temaAtual === "Claro" ? "Escuro" : "Claro";
    localStorage.setItem("Tema", novoTema);
    window.location.reload();
}

window.alternarTema = alternarTema;
