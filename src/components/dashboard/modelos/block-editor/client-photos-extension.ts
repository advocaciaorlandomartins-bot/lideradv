import { Node, mergeAttributes } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    clientPhotos: {
      setClientPhotos: () => ReturnType;
    };
  }
}

/**
 * Placeholder "fotos do cliente" — sem conteúdo editável: na geração pra um
 * cliente, expande nas fotos do documento mais recente dele cujo nome
 * contenha "foto" (ver expandClientPhotos em modelo-fotos-cliente.ts). Se o
 * cliente não tiver nenhum documento assim, o placeholder simplesmente some
 * do documento final.
 */
export const ClientPhotos = Node.create({
  name: "clientPhotos",
  group: "block",
  atom: true,
  selectable: true,

  parseHTML() {
    return [{ tag: 'div[data-type="client-photos"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-type": "client-photos",
        style:
          "border: 1px dashed #94a3b8; padding: 10px 14px; margin: 12px 0; text-align: center; font-size: 11px; color: #64748b; font-style: italic;",
      }),
      "Fotos do cliente (geradas automaticamente a partir do documento enviado)",
    ];
  },

  addCommands() {
    return {
      setClientPhotos:
        () =>
        ({ commands }) =>
          commands.insertContent({ type: this.name }),
    };
  },
});
