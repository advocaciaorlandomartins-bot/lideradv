import { Node, mergeAttributes } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    signatureLineAdvogados: {
      setSignatureLineAdvogados: () => ReturnType;
    };
  }
}

/**
 * Placeholder de "uma linha de assinatura por advogado" — sem texto
 * editável (ao contrário de SignatureLine, que tem um rótulo digitado):
 * na geração pra um cliente, expande em N signatureLine (um por advogado
 * ativo com OAB, ver expandSignatureLineAdvogados em modelo-vars.ts), e o
 * próprio número de advogados nem é conhecido aqui no editor do modelo.
 */
export const SignatureLineAdvogados = Node.create({
  name: "signatureLineAdvogados",
  group: "block",
  atom: true,
  selectable: true,

  parseHTML() {
    return [{ tag: 'div[data-type="signature-line-advogados"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-type": "signature-line-advogados",
        style:
          "border-top: 1px dashed #94a3b8; width: 260px; margin: 24px auto 0; padding-top: 6px; text-align: center; font-size: 11px; color: #64748b; font-style: italic;",
      }),
      "Linha de assinatura — uma por advogado (gerada automaticamente)",
    ];
  },

  addCommands() {
    return {
      setSignatureLineAdvogados:
        () =>
        ({ commands }) =>
          commands.insertContent({ type: this.name }),
    };
  },
});
