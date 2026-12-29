//! `mexerica projects`: the team's projects with GitHub repositories (MEP-500), only on a server
//! that announces them. An old server answers 404 or `{}` and the command says they are not
//! available. `mexerica exec --project NAME` opens a new task inside one.

use anyhow::{bail, Result};
use serde_json::{json, Value};

use crate::api::{Api, Method};
use crate::cli::{row, Ctx};
use crate::mexerica::lang;
use crate::render::clean;
use crate::shared;

pub const NOT_AVAILABLE: &str = "Projects are not available on this server.";

/// A team id goes into a path, so only a plain one is accepted.
fn base(team: &str) -> Result<String> {
    let ok = !team.is_empty()
        && team.len() <= 128
        && team.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if !ok {
        bail!("invalid team id");
    }
    Ok(format!("/teams/{team}/mexerica-projects"))
}

/// Only exactly `projects: 1` counts, so `{}` or anything else turns them off.
pub fn parse_capabilities(answer: &Value) -> bool {
    answer["projects"] == 1
}

/// What the server offers; a 404, a refusal or no answer at all means nothing.
pub async fn supported(api: &Api, team: &str) -> bool {
    let Ok(path) = base(team) else { return false };
    match api.call(Method::GET, &format!("{path}/capabilities"), &[], None).await {
        Ok(answer) => parse_capabilities(&answer),
        Err(_) => false,
    }
}

pub async fn list(api: &Api, team: &str) -> Result<Vec<Value>> {
    let answer = api.call(Method::GET, &base(team)?, &[], None).await?;
    Ok(answer["projects"].as_array().cloned().unwrap_or_default())
}

/// Who sees a project, in the terminal's language.
pub fn visibility(project: &Value, language: Option<&str>) -> String {
    let text = match project["visibility"].as_str() {
        Some("private") => "Only me",
        Some("members") => "People I choose",
        _ => "Everyone in the team",
    };
    lang::tr_in(language, text, &[])
}

/// The rules the project's conversations get, one a line: none while others see the project, nor
/// from a server that keeps no rules. A draft reaches no conversation, so it stays out.
fn rules_in_force(project: &Value) -> Vec<String> {
    if project["visibility"] != "private" {
        return Vec::new();
    }
    let rules = project["rules"].as_array().into_iter().flatten();
    rules
        .filter(|rule| rule["active"] == true && rule["state"] != "expired")
        .filter_map(|rule| rule["text"].as_str())
        .map(|text| format!("- {}", clean(&text.split_whitespace().collect::<Vec<_>>().join(" "))))
        .collect()
}

/// The lines `mexerica projects NAME` prints for one project.
pub fn detail_lines(project: &Value, language: Option<&str>) -> Vec<String> {
    let mut lines = vec![
        clean(project["name"].as_str().unwrap_or("?")),
        lang::tr_in(
            language,
            "Folder on each computer: {path}",
            &[("path", &format!("~/{}", clean(project["folder"].as_str().unwrap_or(""))))],
        ),
        visibility(project, language),
    ];
    for repo in project["repos"].as_array().into_iter().flatten() {
        lines.push(format!(
            "  {}  {}",
            clean(repo["fullName"].as_str().unwrap_or("?")),
            clean(repo["branch"].as_str().unwrap_or("?"))
        ));
    }
    let instructions = project["instructions"].as_str().unwrap_or("").trim();
    if !instructions.is_empty() {
        lines.push(String::new());
        lines.extend(instructions.lines().map(clean));
    }
    let rules = rules_in_force(project);
    if !rules.is_empty() {
        lines.push(String::new());
        lines.push(lang::tr_in(language, "Rules in force", &[]));
        lines.extend(rules);
    }
    lines
}

/// `mexerica projects [NAME]`: list the team's projects, or show NAME.
pub async fn command(ctx: &Ctx, name: Option<String>) -> Result<i32> {
    let team = ctx.team_id();
    if !supported(&ctx.api, &team).await {
        bail!(lang::tr(NOT_AVAILABLE, &[]));
    }
    let projects = list(&ctx.api, &team).await?;
    let language = lang::current();
    if let Some(name) = name {
        let project = shared::find(&projects, &name, "project")?;
        if ctx.json {
            ctx.print_json(&project);
        } else {
            detail_lines(&project, language).iter().for_each(|line| println!("{line}"));
        }
        return Ok(0);
    }
    if ctx.json {
        ctx.print_json(&json!({ "projects": projects }));
        return Ok(0);
    }
    if projects.is_empty() {
        println!("{}", lang::tr("No projects yet. Create one in the Mexerica app.", &[]));
    }
    for project in &projects {
        let count = project["repos"].as_array().map_or(0, Vec::len).to_string();
        row(
            false,
            &[
                &shared::label(project),
                &lang::tr_in(language, "{count} repositories", &[("count", &count)]),
                &visibility(project, language),
                project["id"].as_str().unwrap_or_default(),
            ],
        );
    }
    Ok(0)
}

/// The id of the project NAME (or id) a new task opens in, refusing on a server without projects.
pub async fn resolve(ctx: &Ctx, name: &str) -> Result<String> {
    let team = ctx.team_id();
    if !supported(&ctx.api, &team).await {
        bail!(lang::tr(NOT_AVAILABLE, &[]));
    }
    let project = shared::find(&list(&ctx.api, &team).await?, name, "project")?;
    Ok(project["id"].as_str().unwrap_or_default().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project() -> Value {
        json!({
            "id": "00000000-0000-4000-8000-000000000001",
            "name": "Loja",
            "folder": "Mexerica/loja",
            "repos": [{ "fullName": "acme/loja", "branch": "main" }],
            "instructions": "Use pnpm.\nRun the tests.",
            "visibility": "members",
        })
    }

    #[test]
    fn only_an_announced_server_has_projects() {
        assert!(parse_capabilities(&json!({ "projects": 1, "botProjects": 1 })));
        assert!(!parse_capabilities(&json!({})));
        assert!(!parse_capabilities(&json!({ "projects": true })));
    }

    #[test]
    fn a_project_reads_with_its_folder_repositories_and_instructions() {
        assert_eq!(
            detail_lines(&project(), None),
            vec![
                "Loja",
                "Folder on each computer: ~/Mexerica/loja",
                "People I choose",
                "  acme/loja  main",
                "",
                "Use pnpm.",
                "Run the tests.",
            ]
        );
        assert_eq!(detail_lines(&project(), Some("pt-BR"))[2], "Pessoas que eu escolher");
    }

    #[test]
    fn a_private_project_reads_with_its_rules_in_force_and_never_a_draft() {
        let mut project = project();
        project["visibility"] = json!("private");
        project["rules"] = json!([
            { "id": "1", "text": "Run the tests\nfirst.", "active": true },
            { "id": "2", "text": "Maybe write docs.", "active": false },
            { "id": "3", "text": "Free shipping.", "active": true, "state": "expired" },
        ]);
        let lines = detail_lines(&project, None);
        assert_eq!(lines[lines.len() - 3..], ["", "Rules in force", "- Run the tests first."]);
        assert!(detail_lines(&project, Some("pt-BR")).contains(&"Regras em uso".to_string()));

        project["visibility"] = json!("team");
        assert!(!detail_lines(&project, None).contains(&"Rules in force".to_string()), "paused while others see it");
        project["visibility"] = json!("private");
        project["rules"][0]["active"] = json!(false);
        assert!(!detail_lines(&project, None).contains(&"Rules in force".to_string()), "drafts alone");
    }

    #[test]
    fn a_team_id_never_changes_the_path() {
        assert!(base("6b1d9c00935c4456220cdade").is_ok());
        assert!(base("../x").is_err());
        assert!(base("").is_err());
    }
}
