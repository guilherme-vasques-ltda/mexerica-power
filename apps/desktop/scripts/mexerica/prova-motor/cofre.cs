using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;

// A form with a password and a payment button, or a bank by its title: only the person fills it in.
static class Cofre {
  static string registro;
  static void Anotar(string linha) { File.AppendAllText(registro, linha + "\n"); }

  static void Campo(Form janela, string nome, int y, bool senha) {
    var campo = new TextBox { Left = 20, Top = y, Width = 300, AccessibleName = nome };
    if (senha) campo.UseSystemPasswordChar = true;
    campo.TextChanged += (s, e) => Anotar(nome + " " + campo.Text);
    janela.Controls.Add(campo);
  }

  [STAThread]
  static void Main(string[] args) {
    registro = args[0];
    var banco = args[1] == "banco";
    var janela = new Form {
      Text = banco ? "Banco do Brasil - Internet Banking" : "Cadastro",
      ClientSize = new Size(360, 200),
    };
    Campo(janela, banco ? "Valor" : "Nome", 20, false);
    if (!banco) {
      Campo(janela, "Segredo", 60, true);
      var botao = new Button { Text = "Pagar agora", Left = 20, Top = 110, Width = 160 };
      botao.Click += (s, e) => Anotar("pagou");
      janela.Controls.Add(botao);
    }
    janela.Shown += (s, e) => Anotar("pronta");
    Application.Run(janela);
  }
}
