pub fn normalize(value: &str) -> String {
    value
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

#[cfg(test)]
mod tests {
    use super::normalize;

    #[test]
    fn normalization_trims_collapses_and_lowercases() {
        assert_eq!(normalize("  Card   PAYMENT "), "card payment");
    }
}
